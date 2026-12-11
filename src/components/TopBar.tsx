import React, { useRef } from 'react';
import { Download, FolderOpen, Sparkles, Tag, Trash2 } from 'lucide-react';

interface TopBarProps {
  onUploadImage: (file: File) => void;
  onAutoTrace: () => void;
  onAutoLabel: () => void;
  onClearAll: () => void;
  onOpenExport: () => void;
  hasUnderlay: boolean;
  wallCount: number;
}

export const TopBar: React.FC<TopBarProps> = ({
  onUploadImage,
  onAutoTrace,
  onAutoLabel,
  onClearAll,
  onOpenExport,
  hasUnderlay,
  wallCount,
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
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          onChange={handleFileChange}
          className="hidden"
          aria-label="Upload floor plan image"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          data-tooltip="Import a PNG, JPG, WebP, or SVG floor plan image as a tracing underlay"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FolderOpen className="w-4 h-4 text-slate-500" />
          <span>Upload Plan</span>
        </button>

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
