"use client";

import React, { useState, useRef } from "react";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { 
  Upload, 
  FileSpreadsheet, 
  Globe, 
  Search, 
  Download, 
  RotateCcw, 
  AlertCircle, 
  CheckCircle2, 
  HelpCircle,
  Server,
  Activity,
  Layers,
  MapPin
} from "lucide-react";

interface LookupResult {
  domain: string;
  ip: string;
  provider: string;
  country: string;
  countryCode: string;
  status: "success" | "failed";
}

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [results, setResults] = useState<LookupResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [processedCount, setProcessedCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  // Filter States
  const [searchQuery, setSearchQuery] = useState("");
  const [providerFilter, setProviderFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Trigger file input dialog
  const handleDropzoneClick = () => {
    fileInputRef.current?.click();
  };

  // Handle Drag Over
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(true);
  };

  // Handle Drag Leave
  const handleDragLeave = () => {
    setDragOver(false);
  };

  // Extract domains from parsed rows
  const extractDomains = (data: any[]): string[] => {
    if (!data || data.length === 0) return [];
    
    const domainList: string[] = [];
    
    // Check first row keys to find domain column
    const sampleRow = data[0];
    let domainKey = "";
    
    if (typeof sampleRow === "object" && sampleRow !== null) {
      const keys = Object.keys(sampleRow);
      // Look for a key that contains domain, url, website, host
      domainKey = keys.find(key => {
        const k = key.toLowerCase().trim();
        return k.includes("domain") || k.includes("url") || k.includes("website") || k.includes("host") || k === "name";
      }) || keys[0]; // fallback to first key
    }

    data.forEach(row => {
      let val = "";
      if (typeof row === "string") {
        val = row;
      } else if (typeof row === "object" && row !== null && domainKey) {
        val = row[domainKey];
      } else if (Array.isArray(row)) {
        val = row[0];
      }

      if (val && typeof val === "string") {
        const clean = val.trim().toLowerCase()
          .replace(/^(https?:\/\/)?(www\.)?/, "") // remove protocol/www
          .split("/")[0]                          // remove path
          .split(":")[0];                         // remove port
        
        // Simple domain validation
        if (clean && clean.includes(".") && clean.length > 3) {
          domainList.push(clean);
        }
      }
    });

    return [...new Set(domainList)]; // Unique domains
  };

  // File selection handler
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      processFile(selectedFile);
    }
  };

  // Drop Handler
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const selectedFile = e.dataTransfer.files?.[0];
    if (selectedFile) {
      processFile(selectedFile);
    }
  };

  // Parse file content based on type
  const processFile = (selectedFile: File) => {
    const extension = selectedFile.name.split(".").pop()?.toLowerCase();
    if (extension !== "csv" && extension !== "xlsx" && extension !== "xls") {
      setErrorMessage("Please upload a valid CSV or Excel (.xlsx/.xls) file.");
      return;
    }

    setFile(selectedFile);
    setErrorMessage("");
    setResults([]);
    setProgress(0);
    setProcessedCount(0);
    setTotalCount(0);

    const reader = new FileReader();

    if (extension === "csv") {
      reader.onload = (event) => {
        const text = event.target?.result as string;
        Papa.parse(text, {
          header: true,
          skipEmptyLines: true,
          complete: (parsed) => {
            let domains = extractDomains(parsed.data);
            if (domains.length === 0) {
              // try parsing without header
              Papa.parse(text, {
                header: false,
                skipEmptyLines: true,
                complete: (parsedNoHeader) => {
                  domains = extractDomains(parsedNoHeader.data);
                  if (domains.length === 0) {
                    setErrorMessage("Could not extract any valid domains from the CSV file.");
                  } else {
                    setTotalCount(domains.length);
                    startLookupProcess(domains);
                  }
                }
              });
            } else {
              setTotalCount(domains.length);
              startLookupProcess(domains);
            }
          },
          error: () => {
            setErrorMessage("Error parsing CSV file.");
          }
        });
      };
      reader.readAsText(selectedFile);
    } else {
      // Excel files
      reader.onload = (event) => {
        try {
          const data = new Uint8Array(event.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: "array" });
          const firstSheetName = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[firstSheetName];
          const json = XLSX.utils.sheet_to_json(worksheet);
          const domains = extractDomains(json);
          
          if (domains.length === 0) {
            setErrorMessage("Could not extract any valid domains from the Excel file.");
          } else {
            setTotalCount(domains.length);
            startLookupProcess(domains);
          }
        } catch (err) {
          setErrorMessage("Error parsing Excel file.");
        }
      };
      reader.readAsArrayBuffer(selectedFile);
    }
  };

  // Perform backend batch requests
  const startLookupProcess = async (domainsList: string[]) => {
    setLoading(true);
    const batchSize = 10;
    const allResults: LookupResult[] = [];
    const total = domainsList.length;

    for (let i = 0; i < total; i += batchSize) {
      const batch = domainsList.slice(i, i + batchSize);
      
      try {
        const response = await fetch("/api/lookup", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ domains: batch }),
        });

        if (!response.ok) {
          throw new Error("Failed to process batch lookup");
        }

        const data = await response.json();
        if (data.results && Array.isArray(data.results)) {
          allResults.push(...data.results);
          setResults([...allResults]);
        }
      } catch (err) {
        console.error("Batch lookup error:", err);
        // Fallback for failed batch
        batch.forEach(domain => {
          allResults.push({
            domain,
            ip: "N/A",
            provider: "Lookup Error",
            country: "N/A",
            countryCode: "",
            status: "failed",
          });
        });
        setResults([...allResults]);
      }

      const completed = Math.min(i + batchSize, total);
      setProcessedCount(completed);
      setProgress(Math.round((completed / total) * 100));
    }

    setLoading(false);
  };

  // Reset current state
  const handleReset = () => {
    setFile(null);
    setResults([]);
    setProgress(0);
    setProcessedCount(0);
    setTotalCount(0);
    setErrorMessage("");
    setSearchQuery("");
    setProviderFilter("all");
    setStatusFilter("all");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // Export results as CSV or XLSX
  const exportResults = (type: "csv" | "xlsx") => {
    if (results.length === 0) return;

    const exportData = results.map(r => ({
      Domain: r.domain,
      "IP Address": r.ip,
      "Hosting Provider": r.provider,
      Country: r.country,
      Status: r.status.toUpperCase(),
    }));

    if (type === "csv") {
      const csv = Papa.unparse(exportData);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `domain_lookup_results_${Date.now()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else {
      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Lookup Results");
      XLSX.writeFile(workbook, `domain_lookup_results_${Date.now()}.xlsx`);
    }
  };

  // Filter logic
  const filteredResults = results.filter(r => {
    const matchesSearch = 
      r.domain.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.ip.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.provider.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.country.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesProvider = 
      providerFilter === "all" || 
      (providerFilter === "known" && !r.provider.toLowerCase().includes("unknown") && !r.provider.toLowerCase().includes("unresolved")) ||
      (providerFilter === "unknown" && (r.provider.toLowerCase().includes("unknown") || r.provider.toLowerCase().includes("unresolved")));

    const matchesStatus = 
      statusFilter === "all" || 
      r.status === statusFilter;

    return matchesSearch && matchesProvider && matchesStatus;
  });

  // Extract unique providers (excluding unknowns/offline) for stat count
  const uniqueProvidersCount = new Set(
    results
      .filter(r => r.status === "success" && !r.provider.toLowerCase().includes("unknown"))
      .map(r => r.provider)
  ).size;

  const resolvedCount = results.filter(r => r.status === "success").length;
  const unresolvedCount = results.filter(r => r.status === "failed").length;

  return (
    <div className="container fade-in">
      {/* App Header */}
      <header className="app-header">
        <div className="logo-section">
          <div className="logo-icon">
            <Globe size={22} />
          </div>
          <div>
            <h1 className="logo-title">Domain IP & Provider Lookup</h1>
            <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "2px" }}>
              Bulk DNS Resolution & hosting provider identification
            </p>
          </div>
        </div>
        {results.length > 0 && (
          <button onClick={handleReset} className="btn btn-secondary" style={{ padding: "0.5rem 1rem" }}>
            <RotateCcw size={16} /> Reset
          </button>
        )}
      </header>

      {/* Main Grid */}
      <div className="grid-cols-2">
        {/* Left Side: Upload Zone / Guide */}
        <div style={{ display: "flex", flexDirection: "column", gap: "2rem" }}>
          <div className="glass-card">
            <h2 style={{ fontSize: "1.25rem", marginBottom: "1.25rem" }}>Upload File</h2>
            
            <div 
              className={`dropzone ${dragOver ? "drag-over" : ""}`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={handleDropzoneClick}
            >
              <Upload size={40} className="dropzone-icon" />
              <div>
                <p style={{ fontWeight: 600, marginBottom: "0.25rem" }}>
                  {file ? file.name : "Drag & drop CSV or XLSX file here"}
                </p>
                <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                  or click to select file from device
                </p>
              </div>
              <input 
                type="file" 
                ref={fileInputRef}
                onChange={handleFileChange}
                accept=".csv,.xlsx,.xls"
                className="file-input"
              />
            </div>

            {errorMessage && (
              <div style={{ 
                marginTop: "1rem", 
                color: "#f87171", 
                display: "flex", 
                alignItems: "center", 
                gap: "0.5rem",
                fontSize: "0.9rem",
                background: "rgba(239, 68, 68, 0.1)",
                padding: "0.75rem",
                borderRadius: "0.5rem",
                border: "1px solid rgba(239, 68, 68, 0.2)"
              }}>
                <AlertCircle size={16} /> {errorMessage}
              </div>
            )}

            {/* Progress Bar */}
            {(loading || progress > 0) && (
              <div className="progress-container fade-in">
                <div className="progress-header">
                  <span style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    {loading ? "Resolving domains..." : "Analysis complete"}
                  </span>
                  <span>{processedCount} / {totalCount} ({progress}%)</span>
                </div>
                <div className="progress-bar-bg">
                  <div 
                    className="progress-bar-fill"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Quick Instructions Card */}
          <div className="glass-card info-section">
            <h2 style={{ fontSize: "1.25rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <HelpCircle size={18} style={{ color: "var(--primary)" }} /> Instructions
            </h2>
            
            <div className="step-card">
              <div className="step-num">1</div>
              <div className="step-content">
                <h3>Prepare your Spreadsheet</h3>
                <p>Ensure your CSV or Excel file contains a column representing your website domains.</p>
              </div>
            </div>

            <div className="step-card">
              <div className="step-num">2</div>
              <div className="step-content">
                <h3>Upload & Auto-detect</h3>
                <p>The system will automatically find headers matching "domain", "url", or similar and process them.</p>
              </div>
            </div>

            <div className="step-card">
              <div className="step-num">3</div>
              <div className="step-content">
                <h3>Export Identified Data</h3>
                <p>Download the results table as a new Excel or CSV file complete with resolved IP addresses and hosts.</p>
              </div>
            </div>

            <div className="template-info">
              <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600 }}>Example columns supported:</span>
              <div style={{ marginTop: "0.5rem", display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <code>domain</code>
                <code>website</code>
                <code>url</code>
                <code>domains</code>
              </div>
            </div>
          </div>
        </div>

        {/* Right Side: Results & Analytics */}
        <div style={{ display: "flex", flexDirection: "column", gap: "2rem" }}>
          {/* Stats Bar */}
          {results.length > 0 && (
            <div className="stats-grid fade-in">
              <div className="stat-card">
                <span className="stat-label" style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                  <Layers size={12} /> Total Domains
                </span>
                <span className="stat-val">{results.length}</span>
              </div>
              <div className="stat-card">
                <span className="stat-label" style={{ display: "flex", alignItems: "center", gap: "0.25rem", color: "#34d399" }}>
                  <CheckCircle2 size={12} /> Resolved IPs
                </span>
                <span className="stat-val" style={{ color: "#34d399" }}>{resolvedCount}</span>
              </div>
              <div className="stat-card">
                <span className="stat-label" style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                  <Server size={12} /> Unique ISPs
                </span>
                <span className="stat-val">{uniqueProvidersCount}</span>
              </div>
            </div>
          )}

          {/* Results Table Panel */}
          <div className="glass-card" style={{ flex: 1, minHeight: "350px", display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem", flexWrap: "wrap", gap: "1rem" }}>
              <h2 style={{ fontSize: "1.25rem" }}>Results Database</h2>
              
              {results.length > 0 && (
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <button onClick={() => exportResults("xlsx")} className="btn btn-secondary" style={{ padding: "0.4rem 0.8rem", fontSize: "0.85rem" }}>
                    <FileSpreadsheet size={14} /> Excel
                  </button>
                  <button onClick={() => exportResults("csv")} className="btn btn-secondary" style={{ padding: "0.4rem 0.8rem", fontSize: "0.85rem" }}>
                    <Download size={14} /> CSV
                  </button>
                </div>
              )}
            </div>

            {results.length === 0 ? (
              <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: "var(--text-muted)", gap: "1rem" }}>
                <Activity size={48} style={{ opacity: 0.2 }} />
                <p>No results yet. Upload a file on the left side to get started.</p>
              </div>
            ) : (
              <>
                {/* Control bar */}
                <div className="control-bar fade-in">
                  <div className="search-box">
                    <Search size={16} className="search-icon" />
                    <input 
                      type="text" 
                      placeholder="Search domain, IP, or ISP..." 
                      className="search-input"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>

                  <div className="filter-actions">
                    <select 
                      className="search-input" 
                      style={{ paddingLeft: "1rem", width: "auto", minWidth: "130px" }}
                      value={providerFilter}
                      onChange={(e) => setProviderFilter(e.target.value)}
                    >
                      <option value="all">All Providers</option>
                      <option value="known">Known Providers Only</option>
                      <option value="unknown">Unknown Providers</option>
                    </select>

                    <select 
                      className="search-input" 
                      style={{ paddingLeft: "1rem", width: "auto", minWidth: "120px" }}
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                    >
                      <option value="all">All Statuses</option>
                      <option value="success">Resolved</option>
                      <option value="failed">Unresolved</option>
                    </select>
                  </div>
                </div>

                {/* Table */}
                <div className="table-wrapper fade-in" style={{ flex: 1 }}>
                  <table className="results-table">
                    <thead>
                      <tr>
                        <th>Domain</th>
                        <th>IP Address</th>
                        <th>Hosting Provider</th>
                        <th>Location</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredResults.length === 0 ? (
                        <tr>
                          <td colSpan={5} style={{ textAlign: "center", color: "var(--text-muted)" }}>
                            No matching results found.
                          </td>
                        </tr>
                      ) : (
                        filteredResults.map((r, idx) => (
                          <tr key={idx}>
                            <td style={{ fontWeight: 600 }}>{r.domain}</td>
                            <td>
                              <code style={{ fontFamily: "var(--font-geist-mono)", fontSize: "0.85rem", background: "rgba(255,255,255,0.03)", padding: "0.1rem 0.3rem", borderRadius: "0.25rem" }}>
                                {r.ip}
                              </code>
                            </td>
                            <td>{r.provider}</td>
                            <td>
                              {r.countryCode ? (
                                <span style={{ display: "inline-flex", alignItems: "center" }}>
                                  <MapPin size={12} style={{ marginRight: "0.25rem", color: "var(--text-muted)" }} />
                                  {r.country} ({r.countryCode})
                                </span>
                              ) : "N/A"}
                            </td>
                            <td>
                              <span className={`badge ${r.status === "success" ? "badge-success" : "badge-error"}`}>
                                {r.status === "success" ? "Resolved" : "Failed"}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <footer className="app-footer">
        <p>&copy; {new Date().getFullYear()} Domain Lookup Tool. Fast, secure, and client-side managed parsing.</p>
      </footer>
    </div>
  );
}
