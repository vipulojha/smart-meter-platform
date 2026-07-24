import { useState } from 'react';

export function useUploadState() {
  const [selectedFile, setSelectedFile] = useState(null);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');

  return {
    selectedFile,
    setSelectedFile,
    progress,
    setProgress,
    status,
    setStatus,
    message,
    setMessage,
  };
}
