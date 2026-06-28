import { NextRequest, NextResponse } from "next/server";
import dns from "dns";

// In-memory cache to avoid duplicate API requests for the same IP
const providerCache = new Map<string, { provider: string; country: string; countryCode: string }>();

// Helper to resolve a domain to an IP address
async function resolveDomain(domain: string): Promise<string | null> {
  const cleanDomain = domain.trim().toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, "").split("/")[0];
  if (!cleanDomain) return null;

  return new Promise((resolve) => {
    dns.resolve4(cleanDomain, (err, addresses) => {
      if (err || !addresses || addresses.length === 0) {
        // Fallback to dns.lookup
        dns.lookup(cleanDomain, (lookupErr, address) => {
          if (lookupErr || !address) {
            resolve(null);
          } else {
            resolve(address);
          }
        });
      } else {
        resolve(addresses[0]);
      }
    });
  });
}

// Helper to fetch provider details with a retry/fallback mechanism
async function fetchProviderDetails(ip: string): Promise<{ provider: string; country: string; countryCode: string }> {
  if (providerCache.has(ip)) {
    return providerCache.get(ip)!;
  }

  try {
    // We fetch from ip-api.com (free, 45 requests/minute limit)
    const response = await fetch(`http://ip-api.com/json/${ip}?fields=status,message,isp,org,as,country,countryCode`, {
      headers: {
        "User-Agent": "Domain-IP-Provider-Lookup-App",
      },
      next: { revalidate: 3600 } // Cache in Next.js fetch cache if supported
    });

    if (response.status === 429) {
      // Rate limited
      return { provider: "Rate Limited (Wait & Retry)", country: "Unknown", countryCode: "" };
    }

    if (!response.ok) {
      throw new Error(`HTTP error ${response.status}`);
    }

    const data = await response.json();

    if (data.status === "success") {
      const provider = data.isp || data.org || data.as || "Unknown ISP";
      const result = {
        provider,
        country: data.country || "Unknown",
        countryCode: data.countryCode || "",
      };
      providerCache.set(ip, result);
      return result;
    }
  } catch (error) {
    console.error(`Error resolving provider for IP ${ip}:`, error);
  }

  // Fallback to a placeholder
  return { provider: "Unknown Provider", country: "Unknown", countryCode: "" };
}

// Helper to sleep/delay execution
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function POST(req: NextRequest) {
  try {
    const { domains } = await req.json();

    if (!domains || !Array.isArray(domains)) {
      return NextResponse.json({ error: "Invalid request. 'domains' must be an array of strings." }, { status: 400 });
    }

    const results = [];
    
    // Process domains sequentially or with a tiny delay to avoid overwhelming the DNS resolver & external API
    for (let i = 0; i < domains.length; i++) {
      const originalDomain = domains[i];
      if (typeof originalDomain !== "string" || !originalDomain.trim()) {
        continue;
      }

      const domain = originalDomain.trim();
      const ip = await resolveDomain(domain);

      if (!ip) {
        results.push({
          domain,
          ip: "N/A",
          provider: "Unresolved / Offline",
          country: "N/A",
          countryCode: "",
          status: "failed",
        });
        continue;
      }

      // Add a small delay between provider lookups if we have many domains to avoid hitting 429 rate limit
      if (i > 0 && !providerCache.has(ip)) {
        await sleep(150); // 150ms delay
      }

      const details = await fetchProviderDetails(ip);

      results.push({
        domain,
        ip,
        provider: details.provider,
        country: details.country,
        countryCode: details.countryCode,
        status: "success",
      });
    }

    return NextResponse.json({ results });
  } catch (err: any) {
    console.error("Lookup API error:", err);
    return NextResponse.json({ error: err.message || "Internal Server Error" }, { status: 500 });
  }
}
