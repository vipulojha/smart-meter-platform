import { useEffect, useRef, useState } from 'react';
import { getApiErrorMessage } from '../services/apiClient';
import { fetchUploadPage, uploadFile } from '../services/uploadService';
import UploadPageView from './upload/UploadPageView';

const allowedExtensions = ['.csv', '.xlsx'];
const maxFileSize = 25 * 1024 * 1024;

export default function UploadPage() {
  const inputRef = useRef(null);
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
          setMessage(getApiErrorMessage(error, 'Unable to load upload history.'));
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

    try {
      const response = await uploadFile(selectedFile, {
        onUploadProgress: (event) => {
          if (!event.total) return;
          setProgress((event.loaded / event.total) * 100);
        },
        onRetry: ({ attempt, maxAttempts, delayMs }) => {
          setProgress(0);
          setMessage(`Upload interrupted. Retrying attempt ${attempt} of ${maxAttempts} in ${delayMs / 1000} seconds...`);
        },
      });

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
      setStatus('error');
      setMessage(getApiErrorMessage(error, 'Upload failed. Please try again.'));
    } finally {
      setLoading(false);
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
