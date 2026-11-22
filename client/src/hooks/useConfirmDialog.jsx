import { useCallback, useRef, useState } from 'react';
import ConfirmDialog from '../components/ui/ConfirmDialog';

/**
 * Promise-based confirmation dialog.
 *
 * const { confirm, dialog } = useConfirmDialog();
 * if (await confirm({ title, description })) { ... }
 *
 * Render `{dialog}` inside the component tree.
 */
export function useConfirmDialog() {
  const resolverRef = useRef(null);
  const [options, setOptions] = useState(null);

  const close = useCallback((result) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setOptions(null);
    resolve?.(result);
  }, []);

  const confirm = useCallback((nextOptions = {}) => {
    const normalized =
      typeof nextOptions === 'string' ? { description: nextOptions } : nextOptions;

    return new Promise((resolve) => {
      // A second prompt supersedes the first rather than leaving it unresolved.
      if (resolverRef.current) {
        resolverRef.current(false);
      }
      resolverRef.current = resolve;
      setOptions({
        title: 'Confirm action',
        confirmLabel: 'Confirm',
        ...normalized,
      });
    });
  }, []);

  const dialog = options ? (
    <ConfirmDialog
      open
      title={options.title}
      description={options.description}
      confirmLabel={options.confirmLabel}
      cancelLabel={options.cancelLabel}
      destructive={options.destructive}
      loading={options.loading}
      onConfirm={() => close(true)}
      onCancel={() => close(false)}
    />
  ) : null;

  return { confirm, dialog };
}
