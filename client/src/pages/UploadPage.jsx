import { useRef, useState } from 'react';
import { uploadFile } from '../services/uploadService';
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
    const validationError = validateFile(file);

    if (validationError) {
      setMessage(validationError);
      setStatus('error');
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
    setMessage('File ready to upload.');
    setStatus('ready');
  };

  const handleClear = () => {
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
      });

      setStatus('success');
      setMessage(response.message || 'File uploaded successfully.');
      setHistoryRows((currentRows) => [response.data, ...currentRows]);
      setProgress(100);
      setSelectedFile(null);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    } catch (error) {
      setStatus('error');
      setMessage(error?.response?.data?.message || 'Upload failed. Please try again.');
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
        onBrowse={openBrowser}
        onClear={handleClear}
        onFileSelect={handleFileSelect}
        onUpload={handleUpload}
        loading={loading}
      />
    </div>
  );
}
