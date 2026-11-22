import { useEffect, useRef, useState } from 'react';
import { getApiErrorMessage } from '../services/apiClient';
import { fetchUploadPage, uploadFile } from '../services/uploadService';
import UploadPageView from './upload/UploadPageView';

const allowedExtensions = ['.csv', '.xlsx'];
const maxFileSize = 25 * 1024 * 1024;

export default function UploadPage() {
  const inputRef = useRef(null);
  // Increments whenever the selection is cleared or replaced so an in-flight
  // upload cannot write progress or a result onto a newer selection.
  const uploadRunRef = useRef(0);
  const [selectedFile, setSelectedFile] = useState(null);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');
  const [historyRows, setHistoryRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPagination, setHistoryPagination] = useState({ page: 1, pageSize: 25, total: 0, totalPages: 1 });
  const [lastUploaded, setLastUploaded] = useState(null);

  useEffect(() => {
    let active = true;

    async function loadUploads() {
      setHistoryLoading(true);
      try {
        const result = await fetchUploadPage({ page: historyPage, pageSize: 25 });
        if (active) {
          setHistoryRows(result.items);
          setHistoryPagination(result.pagination);
        }
      } catch (error) {
        if (active) {
          setMessage(getApiErrorMessage(error, 'We couldn’t load your datasets. Refresh the page and try again.'));
          setStatus('error');
        }
      } finally {
        if (active) {
          setHistoryLoading(false);
        }
      }
    }

    loadUploads();

    return () => {
      active = false;
    };
  }, [historyPage]);

  const openBrowser = () => {
    inputRef.current?.click();
  };

  const validateFile = (file) => {
    const extension = `.${file.name.split('.').pop().toLowerCase()}`;

    if (!allowedExtensions.includes(extension)) {
      return 'Only CSV and XLSX files are supported.';
    }

    if (file.size > maxFileSize) {
      return 'File size must be 25 MB or smaller.';
    }

    return '';
  };

  const handleFileSelect = (file) => {
    uploadRunRef.current += 1;
    setLastUploaded(null);
    const validationError = validateFile(file);

    if (validationError) {
      setMessage(validationError);
      setStatus('error');
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
    setMessage('Ready to upload');
    setStatus('ready');
  };

  const handleClear = () => {
    uploadRunRef.current += 1;
    setLastUploaded(null);
    setSelectedFile(null);
    setProgress(0);
    setStatus('idle');
    setMessage('');
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  const handleUpload = async () => {
    if (!selectedFile) {
      setMessage('Choose a file before uploading.');
      setStatus('error');
      return;
    }

    setLoading(true);
    setStatus('uploading');
    setMessage('Uploading file...');
    setProgress(0);
    const runId = uploadRunRef.current + 1;
    uploadRunRef.current = runId;
    const isCurrentRun = () => uploadRunRef.current === runId;

    try {
      const response = await uploadFile(selectedFile, {
        onUploadProgress: (event) => {
          if (!isCurrentRun() || !event.total) return;
          setProgress(Math.min(100, Math.max(0, (event.loaded / event.total) * 100)));
        },
        onRetry: ({ attempt, maxAttempts, delayMs }) => {
          if (!isCurrentRun()) return;
          setProgress(0);
          setMessage(`Upload interrupted. Retrying attempt ${attempt} of ${maxAttempts} in ${delayMs / 1000} seconds...`);
        },
      });

      if (!isCurrentRun()) return;

      setStatus('success');
      setLastUploaded(response.data);
      setMessage(response.message || 'File uploaded successfully.');
      if (historyPage === 1) {
        setHistoryRows((currentRows) => [response.data, ...currentRows].slice(0, 25));
        setHistoryPagination((current) => {
          const total = current.total + 1;
          return { ...current, total, totalPages: Math.max(1, Math.ceil(total / current.pageSize)) };
        });
      } else {
        setHistoryPage(1);
      }
      setProgress(100);
      setSelectedFile(null);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    } catch (error) {
      if (!isCurrentRun()) return;
      setStatus('error');
      setMessage(getApiErrorMessage(error, 'We couldn’t upload this file. Check the file type and size, then try again.'));
    } finally {
      if (isCurrentRun()) {
        setLoading(false);
      }
    }
  };

  return (
    <div className="space-y-4">
      <input
        ref={inputRef}
        type="file"
        accept=".csv,.xlsx"
        className="hidden"
        onChange={(event) => handleFileSelect(event.target.files?.[0])}
      />
      <UploadPageView
        selectedFile={selectedFile}
        progress={progress}
        status={status}
        message={message}
        historyRows={historyRows}
        historyLoading={historyLoading}
        historyPagination={historyPagination}
        onHistoryPageChange={setHistoryPage}
        onBrowse={openBrowser}
        onClear={handleClear}
        onFileSelect={handleFileSelect}
        onUpload={handleUpload}
        loading={loading}
        lastUploaded={lastUploaded}
      />
    </div>
  );
}
