import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Layers, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { FloorPlanLevel } from '../types/floorplan';

const FLOOR_PRESETS = [
  'Basement',
  'Ground Floor',
  '1st Floor',
  '2nd Floor',
  '3rd Floor',
  'Mezzanine',
  'Roof / Terrace',
];

interface FloorTabsBarProps {
  floors: FloorPlanLevel[];
  activeFloorId: string;
  onSelectFloor: (floorId: string) => void;
  onAddFloor: (name: string) => void;
  onRenameFloor: (floorId: string, nextName: string) => void;
  onDuplicateFloor: (floorId: string) => void;
  onDeleteFloor: (floorId: string) => void;
}

export const FloorTabsBar: React.FC<FloorTabsBarProps> = ({
  floors,
  activeFloorId,
  onSelectFloor,
  onAddFloor,
  onRenameFloor,
  onDuplicateFloor,
  onDeleteFloor,
}) => {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!addOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setAddOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [addOpen]);

  const startRename = (floor: FloorPlanLevel) => {
    setRenamingId(floor.id);
    setRenameDraft(floor.name);
  };

  const commitRename = () => {
    if (renamingId && renameDraft.trim()) {
      onRenameFloor(renamingId, renameDraft.trim());
    }
    setRenamingId(null);
    setRenameDraft('');
  };

  const handleAddCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customName.trim();
    if (!trimmed) return;
    onAddFloor(trimmed);
    setCustomName('');
    setAddOpen(false);
  };

  const handleAddPreset = (preset: string) => {
    const existingCount = floors.filter(
      (f) => f.name.toLowerCase() === preset.toLowerCase()
    ).length;
    const finalName = existingCount > 0 ? `${preset} ${existingCount + 1}` : preset;
    onAddFloor(finalName);
    setAddOpen(false);
  };

  const activeFloor = floors.find((f) => f.id === activeFloorId) ?? floors[0];

  return (
    <div
      role="region"
      aria-label="Floor levels"
      data-testid="floor-tabs-bar"
      className="h-9 bg-slate-50 border-b border-slate-200 px-4 flex items-center justify-between gap-3 shrink-0 z-10"
    >
      {/* Left: Floor Level Tabs */}
      <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 pr-1 shrink-0 whitespace-nowrap">
          <Layers className="w-3.5 h-3.5 text-slate-400" />
          <span>Floors</span>
        </span>

        <div role="tablist" aria-label="Building floors" className="flex items-center gap-1">
          {floors.map((floor) => {
            const isActive = floor.id === activeFloorId;
            const isRenaming = renamingId === floor.id;
            const hvacTaggedCount = Object.keys(floor.roomHvacTags ?? {}).length;

            if (isRenaming) {
              return (
                <form
                  key={floor.id}
                  onSubmit={(e) => {
                    e.preventDefault();
                    commitRename();
                  }}
                  className="inline-flex items-center gap-1 bg-white border border-blue-500 rounded px-1.5 py-0.5 shrink-0"
                >
                  <input
                    type="text"
                    autoFocus
                    aria-label="Rename floor"
                    data-testid="floor-rename-input"
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setRenamingId(null);
                        setRenameDraft('');
                      }
                    }}
                    className="w-28 text-xs text-slate-900 focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Save floor name"
                    data-tooltip="Save the new floor name"
                    className="p-0.5 text-emerald-700 hover:text-emerald-900 cursor-pointer"
                  >
                    <Check className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Cancel rename"
                    onClick={() => {
                      setRenamingId(null);
                      setRenameDraft('');
                    }}
                    data-tooltip="Cancel renaming this floor"
                    className="p-0.5 text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </form>
              );
            }

            return (
              <button
                key={floor.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`floor-tab-${floor.id}`}
                onClick={() => onSelectFloor(floor.id)}
                onDoubleClick={() => startRename(floor)}
                data-tooltip={`Switch to ${floor.name} (double-click to rename)`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-white border-slate-300 text-slate-900 font-semibold shadow-2xs'
                    : 'bg-transparent border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/70'
                }`}
              >
                <span>{floor.name}</span>
                {floor.walls.length > 0 && (
                  <span className="text-[10px] font-mono tabular-nums text-slate-400">
                    {floor.walls.length}w
                  </span>
                )}
                {hvacTaggedCount > 0 && (
                  <span className="text-[10px] font-mono tabular-nums text-emerald-700">
                    {hvacTaggedCount}H
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Floor Actions */}
      <div className="relative flex items-center gap-1 shrink-0" ref={popoverRef}>
        <button
          type="button"
          onClick={() => setAddOpen((prev) => !prev)}
          data-testid="add-floor-btn"
          data-tooltip="Add a new floor level (Basement, 1st Floor, 2nd Floor, Roof, or custom)"
          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-blue-700 hover:text-blue-900 hover:bg-blue-50 border border-blue-200 bg-white rounded transition-colors whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Floor</span>
        </button>

        {activeFloor && (
          <>
            <button
              type="button"
              onClick={() => onDuplicateFloor(activeFloor.id)}
              data-testid="duplicate-floor-btn"
              data-tooltip={`Duplicate ${activeFloor.name} layout into a new floor`}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-white rounded border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
              aria-label="Duplicate active floor"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => startRename(activeFloor)}
              data-testid="rename-floor-btn"
              data-tooltip={`Rename ${activeFloor.name}`}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-white rounded border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
              aria-label="Rename active floor"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteFloor(activeFloor.id)}
              disabled={floors.length <= 1}
              data-testid="delete-floor-btn"
              data-tooltip={
                floors.length <= 1
                  ? 'At least one floor must remain in the project'
                  : `Delete ${activeFloor.name} from the project`
              }
              className="p-1 text-slate-500 hover:text-red-600 hover:bg-white rounded border border-transparent hover:border-slate-200 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              aria-label="Delete active floor"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </>
        )}

        {addOpen && (
          <div
            data-testid="add-floor-popover"
            className="absolute right-0 top-full mt-1.5 w-60 bg-white border border-slate-200 rounded-md shadow-lg p-2.5 z-40 space-y-2"
          >
            <div className="text-[11px] font-semibold text-slate-700">
              Quick Add Floor Level
            </div>
            <div className="grid grid-cols-2 gap-1">
              {FLOOR_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  data-testid={`floor-preset-${preset.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                  onClick={() => handleAddPreset(preset)}
                  data-tooltip={`Create a new ${preset} level`}
                  className="px-2 py-1 text-left text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-blue-50 hover:text-blue-800 border border-slate-200 hover:border-blue-200 rounded transition-colors cursor-pointer truncate"
                >
                  {preset}
                </button>
              ))}
            </div>
            <form onSubmit={handleAddCustom} className="pt-1 border-t border-slate-100 flex gap-1">
              <input
                type="text"
                data-testid="custom-floor-name-input"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Custom floor name..."
                aria-label="Custom floor name"
                className="flex-1 min-w-0 px-2 py-1 text-xs border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                data-testid="custom-floor-submit-btn"
                data-tooltip="Add a new floor using the custom name"
                className="px-2.5 py-1 text-xs font-medium text-white bg-slate-900 rounded hover:bg-slate-800 cursor-pointer"
              >
                Add
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
