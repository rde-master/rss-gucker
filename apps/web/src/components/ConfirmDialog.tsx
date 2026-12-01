import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Button, Dialog } from './ui';

interface ConfirmOptions {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  danger?: boolean;
}

/** Rückfrage als Dialog: `const ok = await confirm({...})`. */
export function useConfirm(): [ReactNode, (options: ConfirmOptions) => Promise<boolean>] {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<(value: boolean) => void>(undefined);

  const confirm = useCallback((opts: ConfirmOptions) => {
    setOptions(opts);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const finish = (value: boolean) => {
    resolver.current?.(value);
    resolver.current = undefined;
    setOptions(null);
  };

  const element = (
    <Dialog
      open={!!options}
      onClose={() => finish(false)}
      title={options?.title ?? ''}
      footer={
        <>
          <Button onClick={() => finish(false)}>Abbrechen</Button>
          <Button
            variant={options?.danger ? 'danger' : 'primary'}
            onClick={() => finish(true)}
            autoFocus
          >
            {options?.confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-stone-700 dark:text-stone-300">{options?.message}</div>
    </Dialog>
  );
  return [element, confirm];
}
