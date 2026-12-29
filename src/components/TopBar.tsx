import React, { useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FolderOpen,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';

interface TopBarProps {
  onUploadImage: (file: File) => void;
  onAutoTrace: () => void;
  onAutoLabel: () => void;
  onClearAll: () => void;
  onOpenExport: () => void;
  hasUnderlay: boolean;
  wallCount: number;
  isLoadingPdf?: boolean;
  pdfPageInfo?: { pageNumber: number; pageCount: number } | null;
  onChangePdfPage?: (pageNumber: number) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  onUploadImage,
  onAutoTrace,
  onAutoLabel,
  onClearAll,
  onOpenExport,
  hasUnderlay,
  wallCount,
  isLoadingPdf = false,
  pdfPageInfo = null,
  onChangePdfPage,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadImage(file);
      e.target.value = '';
    }
  };

  return (
    <header className="h-14 bg-white border-b border-slate-200 px-5 flex items-center justify-between gap-8 shrink-0 z-20">
      {/* Zone 1: Single-element Brand Wordmark */}
      <div className="shrink-0">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
          PlanTrace Studio
        </span>
      </div>

      {/* Zone 2: Clean single-line action links */}
      <nav aria-label="Floor plan actions" className="flex items-center gap-5 overflow-x-auto">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml,application/pdf,.pdf"
          onChange={handleFileChange}
          className="hidden"
          aria-label="Upload floor plan image or PDF"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isLoadingPdf}
          data-tooltip="Import a PNG, JPG, WebP, SVG, or PDF floor plan as a tracing underlay"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-slate-900 disabled:opacity-50 disabled:cursor-wait transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FolderOpen className="w-4 h-4 text-slate-500" />
          <span>{isLoadingPdf ? 'Loading PDF...' : 'Upload Plan'}</span>
        </button>

        {pdfPageInfo && pdfPageInfo.pageCount > 1 && onChangePdfPage && (
          <div
            data-testid="pdf-page-switcher"
            className="inline-flex items-center gap-1 border border-slate-200 rounded-md px-1 py-0.5 bg-slate-50 shrink-0"
          >
            <button
              type="button"
              onClick={() => onChangePdfPage(pdfPageInfo.pageNumber - 1)}
              disabled={isLoadingPdf || pdfPageInfo.pageNumber <= 1}
              aria-label="Previous PDF page"
              data-testid="pdf-prev-page"
              data-tooltip="Switch to the previous page of the uploaded PDF floor plan"
              className="p-0.5 text-slate-600 hover:text-slate-900 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span
              data-testid="pdf-page-indicator"
              className="px-1 text-xs font-mono tabular-nums text-slate-700 whitespace-nowrap"
            >
              p.{pdfPageInfo.pageNumber}/{pdfPageInfo.pageCount}
            </span>
            <button
              type="button"
              onClick={() => onChangePdfPage(pdfPageInfo.pageNumber + 1)}
              disabled={isLoadingPdf || pdfPageInfo.pageNumber >= pdfPageInfo.pageCount}
              aria-label="Next PDF page"
              data-testid="pdf-next-page"
              data-tooltip="Switch to the next page of the uploaded PDF floor plan"
              className="p-0.5 text-slate-600 hover:text-slate-900 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onAutoTrace}
          disabled={!hasUnderlay}
          data-tooltip="Automatically detect and trace outer and inner walls from the uploaded floor plan"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-blue-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Sparkles className="w-4 h-4 text-blue-600" />
          <span>Auto-Trace Walls</span>
        </button>

        <button
          type="button"
          onClick={onAutoLabel}
          disabled={wallCount < 3}
          data-tooltip="Detect enclosed rooms and automatically generate room name and carpet area labels"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-blue-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Tag className="w-4 h-4 text-slate-500" />
          <span>Auto-Label Rooms</span>
        </button>

        <button
          type="button"
          onClick={onClearAll}
          disabled={wallCount === 0}
          data-tooltip="Remove all traced walls, openings, dimensions, area zones, and labels from the canvas"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-red-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Trash2 className="w-4 h-4" />
          <span>Clear Drawing</span>
        </button>
      </nav>

      {/* Zone 3: Single Primary Action CTA */}
      <div className="shrink-0">
        <button
          type="button"
          onClick={onOpenExport}
          data-tooltip="Export your floor plan drawing as SVG, PNG, JPEG, or PDF"
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Drawing</span>
        </button>
      </div>
    </header>
  );
};
