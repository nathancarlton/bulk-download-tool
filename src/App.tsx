import React, { useState, useRef, useCallback } from 'react';
import { Upload, Play, Pause, AlertCircle, Archive } from 'lucide-react';
import JSZip from 'jszip';

interface DownloadStatus {
  url: string;
  status: 'pending' | 'completed' | 'error';
  filename: string;
  error?: string;
}

function App() {
  const [urls, setUrls] = useState<string[]>([]);
  const [downloadStatus, setDownloadStatus] = useState<DownloadStatus[]>([]);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [progress, setProgress] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const downloadLinkRef = useRef<HTMLAnchorElement | null>(null);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      const lines = text.split('\n').map(line => line.trim()).filter(line => line);
      setUrls(lines);
      const initialStatus: DownloadStatus[] = lines.map(url => ({
        url,
        status: 'pending',
        filename: getFilenameFromUrl(url)
      }));
      setDownloadStatus(initialStatus);
      setProgress(0);
    };
    reader.readAsText(file);
  };

  const getFilenameFromUrl = (url: string): string => {
    try {
      const urlObj = new URL(url);
      const pathname = urlObj.pathname;
      return pathname.substring(pathname.lastIndexOf('/') + 1);
    } catch (e) {
      return 'unknown-file';
    }
  };

  const downloadFile = async (url: string, index: number) => {
    try {
      const response = await fetch(url, {
        mode: 'cors',
        credentials: 'same-origin'
      });
      
      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
      
      const blob = await response.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      
      // Create an invisible link element if it doesn't exist
      if (!downloadLinkRef.current) {
        const link = document.createElement('a');
        link.style.display = 'none';
        document.body.appendChild(link);
        downloadLinkRef.current = link;
      }

      // Set up the download
      downloadLinkRef.current.href = downloadUrl;
      downloadLinkRef.current.download = getFilenameFromUrl(url);
      downloadLinkRef.current.target = '_blank'; // Open in new tab
      downloadLinkRef.current.rel = 'noopener noreferrer';
      downloadLinkRef.current.click();
      
      // Clean up the object URL
      window.URL.revokeObjectURL(downloadUrl);

      // Add a delay to allow the download to initialize
      await new Promise(resolve => setTimeout(resolve, 1500));

      setDownloadStatus(prev => {
        const newStatus = [...prev];
        newStatus[index] = { ...newStatus[index], status: 'completed' };
        return newStatus;
      });
    } catch (error) {
      console.error('Download error:', error);
      setDownloadStatus(prev => {
        const newStatus = [...prev];
        newStatus[index] = {
          ...newStatus[index],
          status: 'error',
          error: error instanceof Error ? error.message : 'Unknown error'
        };
        return newStatus;
      });
    }
  };

  const downloadAsZip = async () => {
    setIsZipping(true);
    const zip = new JSZip();
    let completedFiles = 0;

    try {
      // Download all files and add them to the zip
      for (const [index, item] of downloadStatus.entries()) {
        if (abortControllerRef.current?.signal.aborted) break;

        try {
          const response = await fetch(item.url, {
            mode: 'cors',
            credentials: 'same-origin'
          });
          
          if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
          
          const blob = await response.blob();
          zip.file(item.filename, blob);
          
          completedFiles++;
          setProgress((completedFiles / downloadStatus.length) * 100);
          
          setDownloadStatus(prev => {
            const newStatus = [...prev];
            newStatus[index] = { ...newStatus[index], status: 'completed' };
            return newStatus;
          });
        } catch (error) {
          console.error(`Error downloading ${item.url}:`, error);
          setDownloadStatus(prev => {
            const newStatus = [...prev];
            newStatus[index] = {
              ...newStatus[index],
              status: 'error',
              error: error instanceof Error ? error.message : 'Unknown error'
            };
            return newStatus;
          });
        }
      }

      // Generate the zip file
      const content = await zip.generateAsync({ type: 'blob' });
      
      // Create download link for the zip
      const url = window.URL.createObjectURL(content);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'downloads.zip';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      
    } catch (error) {
      console.error('Error creating zip:', error);
    } finally {
      setIsZipping(false);
    }
  };

  const startDownloads = useCallback(async () => {
    setIsDownloading(true);
    abortControllerRef.current = new AbortController();

    const pendingDownloads = downloadStatus.filter(item => item.status === 'pending');
    const total = pendingDownloads.length;

    for (let i = 0; i < downloadStatus.length; i++) {
      if (abortControllerRef.current.signal.aborted) break;
      
      if (downloadStatus[i].status === 'pending') {
        await downloadFile(downloadStatus[i].url, i);
        const completed = downloadStatus.filter(item => item.status === 'completed').length;
        setProgress((completed / total) * 100);
      }
    }

    setIsDownloading(false);
  }, [downloadStatus]);

  const pauseDownloads = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsDownloading(false);
      setIsZipping(false);
    }
  };

  const saveProgress = () => {
    const data = JSON.stringify(downloadStatus);
    const blob = new Blob([data], { type: 'application/json' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'download-progress.json';
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  };

  const loadProgress = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const savedStatus = JSON.parse(e.target?.result as string) as DownloadStatus[];
        setDownloadStatus(savedStatus);
        setUrls(savedStatus.map(item => item.url));
        const completed = savedStatus.filter(item => item.status === 'completed').length;
        setProgress((completed / savedStatus.length) * 100);
      } catch (error) {
        console.error('Error loading progress file:', error);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="min-h-screen bg-gray-100 p-8">
      <div className="max-w-4xl mx-auto">
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <h1 className="text-2xl font-bold mb-4">Bulk File Downloader</h1>
          
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Upload URL List (CSV)
              </label>
              <input
                type="file"
                accept=".csv,.txt"
                onChange={handleFileUpload}
                ref={fileInputRef}
                className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
              />
            </div>

            <div className="flex space-x-4">
              <button
                onClick={startDownloads}
                disabled={isDownloading || isZipping || urls.length === 0}
                className="flex items-center px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50"
              >
                <Play className="w-4 h-4 mr-2" />
                {isDownloading ? 'Downloading...' : 'Download Individually'}
              </button>

              <button
                onClick={downloadAsZip}
                disabled={isDownloading || isZipping || urls.length === 0}
                className="flex items-center px-4 py-2 bg-indigo-600 text-white rounded-md hover:bg-indigo-700 disabled:opacity-50"
              >
                <Archive className="w-4 h-4 mr-2" />
                {isZipping ? 'Creating Zip...' : 'Download as Zip'}
              </button>

              <button
                onClick={pauseDownloads}
                disabled={!isDownloading && !isZipping}
                className="flex items-center px-4 py-2 bg-yellow-600 text-white rounded-md hover:bg-yellow-700 disabled:opacity-50"
              >
                <Pause className="w-4 h-4 mr-2" />
                Pause
              </button>

              <button
                onClick={saveProgress}
                disabled={urls.length === 0}
                className="flex items-center px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 disabled:opacity-50"
              >
                <Upload className="w-4 h-4 mr-2" />
                Save Progress
              </button>

              <input
                type="file"
                accept=".json"
                onChange={loadProgress}
                className="hidden"
                id="load-progress"
              />
              <label
                htmlFor="load-progress"
                className="flex items-center px-4 py-2 bg-purple-600 text-white rounded-md hover:bg-purple-700 cursor-pointer"
              >
                <Upload className="w-4 h-4 mr-2" />
                Load Progress
              </label>
            </div>

            {urls.length > 0 && (
              <div>
                <div className="mb-2">
                  <div className="flex justify-between text-sm text-gray-600">
                    <span>Progress</span>
                    <span>{Math.round(progress)}%</span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2.5">
                    <div
                      className="bg-blue-600 h-2.5 rounded-full"
                      style={{ width: `${progress}%` }}
                    ></div>
                  </div>
                </div>

                <div className="mt-4 border rounded-lg overflow-hidden">
                  <div className="max-h-96 overflow-y-auto">
                    <table className="min-w-full divide-y divide-gray-200">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                            File
                          </th>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                            Status
                          </th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-gray-200">
                        {downloadStatus.map((item, index) => (
                          <tr key={index}>
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                              {item.filename}
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                                  item.status === 'completed'
                                    ? 'bg-green-100 text-green-800'
                                    : item.status === 'error'
                                    ? 'bg-red-100 text-red-800'
                                    : 'bg-yellow-100 text-yellow-800'
                                }`}
                              >
                                {item.status === 'error' && (
                                  <AlertCircle className="w-4 h-4 mr-1" />
                                )}
                                {item.status.charAt(0).toUpperCase() + item.status.slice(1)}
                              </span>
                              {item.error && (
                                <p className="text-xs text-red-600 mt-1">{item.error}</p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;