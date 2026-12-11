import React, { useState } from 'react';
import { Download, X } from 'lucide-react';

interface ExportModalProps {
  hasUnderlay: boolean;
  wallCount: number;
  openingCount: number;
  labelCount: number;
  onExportSvg: (includeUnderlay: boolean) => void;
  onExportPng: (includeUnderlay: boolean) => void;
  onExportJpeg: (includeUnderlay: boolean) => void;
  onExportPdf: (includeUnderlay: boolean) => void;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  hasUnderlay,
  wallCount,
  openingCount,
  labelCount,
  onExportSvg,
  onExportPng,
  onExportJpeg,
  onExportPdf,
  onClose,
}) => {
  const [includeUnderlay, setIncludeUnderlay] = useState(false);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg shadow-lg w-full max-w-md overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 id="export-modal-title" className="font-display text-base font-semibold text-slate-900">
            Export Line Drawing
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            data-tooltip="Close export options and return to the floor plan"
            className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span className="font-mono tabular-nums font-medium text-slate-900">{wallCount} walls</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums font-medium text-slate-900">{openingCount} openings</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums font-medium text-slate-900">{labelCount} labels</span>
          </div>

          {hasUnderlay && (
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeUnderlay}
                onChange={(e) => setIncludeUnderlay(e.target.checked)}
                className="accent-blue-600 rounded"
              />
              <span>Include floor plan underlay image</span>
            </label>
          )}

          <div className="grid grid-cols-2 gap-3 pt-2">
            <button
              type="button"
              onClick={() => onExportSvg(includeUnderlay)}
              data-tooltip="Download scalable SVG vector drawing with walls, openings, labels, and compass directions"
              className="flex flex-col items-start p-3.5 border border-slate-200 rounded-md hover:border-blue-600 hover:bg-blue-50/40 transition-colors text-left cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Download className="w-4 h-4 text-blue-600" />
                <span>SVG Vector</span>
              </span>
              <span className="text-xs text-slate-500 mt-1">
                Editable architectural line work for CAD &amp; Illustrator
              </span>
            </button>

            <button
              type="button"
              onClick={() => onExportPng(includeUnderlay)}
              data-tooltip="Download lossless high-resolution PNG image of the current floor plan"
              className="flex flex-col items-start p-3.5 border border-slate-200 rounded-md hover:border-blue-600 hover:bg-blue-50/40 transition-colors text-left cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Download className="w-4 h-4 text-slate-700" />
                <span>PNG Image</span>
              </span>
              <span className="text-xs text-slate-500 mt-1">
                Lossless high-resolution raster sheet with labels
              </span>
            </button>

            <button
              type="button"
              onClick={() => onExportJpeg(includeUnderlay)}
              data-tooltip="Download compact JPEG image for fast sharing and previewing"
              className="flex flex-col items-start p-3.5 border border-slate-200 rounded-md hover:border-blue-600 hover:bg-blue-50/40 transition-colors text-left cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Download className="w-4 h-4 text-emerald-600" />
                <span>JPEG Image</span>
              </span>
              <span className="text-xs text-slate-500 mt-1">
                Compact high-contrast drawing for quick sharing
              </span>
            </button>

            <button
              type="button"
              onClick={() => onExportPdf(includeUnderlay)}
              data-tooltip="Download print-ready A4 PDF sheet with scale summary footer"
              className="flex flex-col items-start p-3.5 border border-slate-200 rounded-md hover:border-blue-600 hover:bg-blue-50/40 transition-colors text-left cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Download className="w-4 h-4 text-rose-600" />
                <span>PDF Document</span>
              </span>
              <span className="text-xs text-slate-500 mt-1">
                Print-ready A4 architectural sheet with scale summary
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
