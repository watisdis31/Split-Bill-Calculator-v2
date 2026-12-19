import { useEffect, useMemo } from "react";
import { Button } from "./Layout";

export const MAX_SCAN_IMAGES = 5;

/** Preview of the images chosen for scanning, with add-more / remove / scan actions. */
export function ScanImagePicker({
  files,
  scanning,
  onAddMore,
  onRemove,
  onScan,
  onCancel,
}: {
  files: File[];
  scanning: boolean;
  onAddMore: () => void;
  onRemove: (index: number) => void;
  onScan: () => void;
  onCancel: () => void;
}) {
  const previews = useMemo(() => files.map((file) => URL.createObjectURL(file)), [files]);

  useEffect(() => {
    return () => previews.forEach((url) => URL.revokeObjectURL(url));
  }, [previews]);

  if (files.length === 0) return null;

  return (
    <section className="card">
      <h2>Images to scan</h2>
      <p className="muted">
        {files.length > 1
          ? "These are scanned together as one bill. Keep them in scrolling order; overlapping screenshots are fine."
          : "Add more screenshots if the bill is long."}
      </p>
      <ul className="scan-previews">
        {previews.map((url, index) => (
          <li className="scan-preview" key={url}>
            <img src={url} alt={`Bill image ${index + 1}`} />
            <button
              type="button"
              className="scan-preview-remove"
              aria-label={`Remove image ${index + 1}`}
              disabled={scanning}
              onClick={() => onRemove(index)}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <div className="scan-picker-actions">
        <Button
          type="button"
          className="btn-secondary"
          disabled={scanning || files.length >= MAX_SCAN_IMAGES}
          onClick={onAddMore}
        >
          {files.length >= MAX_SCAN_IMAGES ? `Maximum ${MAX_SCAN_IMAGES} images` : "Add more images"}
        </Button>
        <Button type="button" loading={scanning} loadingLabel="Scanning bill..." onClick={onScan}>
          {files.length === 1 ? "Scan image" : `Scan ${files.length} images`}
        </Button>
        <Button type="button" className="btn-secondary" disabled={scanning} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}
