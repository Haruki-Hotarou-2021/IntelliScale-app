import { useRef, useState } from 'react';

interface AttachmentBarProps {
  files: File[];
  onAddFiles: (newFiles: File[]) => void;
  onRemoveFile: (index: number) => void;
  onToast?: (msg: string) => void;
}

const MAX_FILE_BYTES = 12 * 1024 * 1024;

export function AttachmentBar({
  files,
  onAddFiles,
  onRemoveFile,
  onToast,
}: AttachmentBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const acceptList = (rawList: File[]) => {
    if (!rawList.length) return;
    const valid = rawList.filter((x) => x.size > 0 && x.size <= MAX_FILE_BYTES);
    if (valid.length < rawList.length) {
      onToast?.('Arquivo muito grande (máx. 12 MB).');
    }
    if (valid.length > 0) {
      onAddFiles(valid);
    }
  };

  const openPicker = () => {
    const el = inputRef.current;
    if (!el) return;
    try {
      el.value = '';
    } catch {
      // ignore read-only input value errors
    }
    el.click();
  };

  const handlePasteButton = async () => {
    try {
      if (navigator.clipboard && 'read' in navigator.clipboard) {
        const items = await navigator.clipboard.read();
        const pastedFiles: File[] = [];
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            const ext = imgType.split('/')[1] || 'png';
            pastedFiles.push(new File([blob], `imagem-colada.${ext}`, { type: imgType }));
          } else if (item.types.includes('text/plain')) {
            const blob = await item.getType('text/plain');
            const text = (await blob.text()).trim();
            if (text) {
              pastedFiles.push(new File([text], 'texto-colado.txt', { type: 'text/plain' }));
            }
          }
        }
        if (pastedFiles.length > 0) {
          acceptList(pastedFiles);
          return;
        }
      }
      if (navigator.clipboard && 'readText' in navigator.clipboard) {
        const text = (await navigator.clipboard.readText()).trim();
        if (text) {
          acceptList([new File([text], 'texto-colado.txt', { type: 'text/plain' })]);
          return;
        }
      }
      onToast?.('Nada encontrado na área de transferência.');
    } catch {
      onToast?.('Use o botão Anexar arquivo ou cole direto no campo de texto.');
    }
  };

  return (
    <div
      className="row"
      style={{
        marginTop: 8,
        padding: dragging ? '6px 8px' : undefined,
        border: dragging ? '1px dashed var(--ac)' : undefined,
        borderRadius: dragging ? 8 : undefined,
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        acceptList(Array.from(e.dataTransfer.files || []));
      }}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: -9999,
          top: -9999,
          width: 1,
          height: 1,
          opacity: 0,
          pointerEvents: 'none',
        }}
        accept="image/*,.pdf,application/pdf,.xlsx,.xls,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,.txt,.csv,.tsv,.json,.md"
        onChange={(e) => {
          const picked = Array.from(e.target.files || []);
          acceptList(picked);
        }}
      />

      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openPicker();
        }}
      >
        📎 Anexar arquivo
      </button>

      <button
        type="button"
        title="Colar imagem ou texto copiado"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void handlePasteButton();
        }}
      >
        📋 Colar
      </button>

      {files.map((f, i) => (
        <span
          key={`${f.name}-${f.size}-${i}`}
          className="mu"
          style={{
            border: '1px solid var(--bd)',
            borderRadius: 14,
            padding: '2px 8px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {f.name.slice(0, 24)}
          <button
            type="button"
            onClick={() => onRemoveFile(i)}
            style={{
              border: 'none',
              background: 'transparent',
              padding: 0,
              minHeight: 0,
              fontSize: 13,
              lineHeight: 1,
            }}
            aria-label="Remover anexo"
          >
            ✕
          </button>
        </span>
      ))}

      {files.length === 0 && (
        <span className="mu">PDF, Excel, imagem ou texto</span>
      )}
    </div>
  );
}
