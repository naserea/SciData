import React, { useRef, useState } from 'react';
import { Crosshair, RotateCcw, Save, Trash2, Upload } from 'lucide-react';
import type { DataTableAsset, DatasetRow, ReferenceFigureAsset } from '../core/types';
import { profileColumns } from '../core/ingest/csvParser';

interface FigureDigitiserProps {
  referenceFigures: ReferenceFigureAsset[];
  initialImageUrl?: string;
  initialTitle?: string;
  onSaveDigitisedTable: (table: DataTableAsset) => void;
}

interface CalPoint {
  px: number;
  py: number;
  val: string;
}

type CalStep = 'x1' | 'x2' | 'y1' | 'y2' | 'pick';

export const FigureDigitiser: React.FC<FigureDigitiserProps> = ({
  referenceFigures,
  initialImageUrl,
  initialTitle,
  onSaveDigitisedTable,
}) => {
  const [imageUrl, setImageUrl] = useState<string>(initialImageUrl || referenceFigures[0]?.url || '');
  const [tableName, setTableName] = useState<string>(initialTitle ? `${initialTitle} [DIG]` : 'Digitised Curve [DIG]');
  const [xName, setXName] = useState('X_value');
  const [yName, setYName] = useState('Y_value');
  const [step, setStep] = useState<CalStep>('x1');
  const [x1, setX1] = useState<CalPoint | null>(null);
  const [x2, setX2] = useState<CalPoint | null>(null);
  const [y1, setY1] = useState<CalPoint | null>(null);
  const [y2, setY2] = useState<CalPoint | null>(null);
  const [points, setPoints] = useState<{ px: number; py: number; label: string }[]>([]);
  const [imgDim, setImgDim] = useState<{ w: number; h: number }>({ w: 1000, h: 600 });
  const containerRef = useRef<HTMLDivElement | null>(null);

  const resetCalibration = () => {
    setX1(null);
    setX2(null);
    setY1(null);
    setY2(null);
    setPoints([]);
    setStep('x1');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    setTableName(`${file.name.replace(/\.[^.]+$/, '')} [DIG]`);
    resetCalibration();
  };

  const handleImageClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * imgDim.w;
    const py = ((e.clientY - rect.top) / rect.height) * imgDim.h;

    if (step === 'x1') {
      setX1({ px, py, val: '0' });
      setStep('x2');
    } else if (step === 'x2') {
      setX2({ px, py, val: '100' });
      setStep('y1');
    } else if (step === 'y1') {
      setY1({ px, py, val: '0' });
      setStep('y2');
    } else if (step === 'y2') {
      setY2({ px, py, val: '100' });
      setStep('pick');
    } else {
      setPoints((prev) => [...prev, { px, py, label: `P${prev.length + 1}` }]);
    }
  };

  const isCalibrated = Boolean(x1 && x2 && y1 && y2 && Math.abs(x2.px - x1.px) > 2 && Math.abs(y2.py - y1.py) > 2);

  const convertPoint = (px: number, py: number): { x: number; y: number } | null => {
    if (!isCalibrated || !x1 || !x2 || !y1 || !y2) return null;
    const vx1 = Number(x1.val);
    const vx2 = Number(x2.val);
    const vy1 = Number(y1.val);
    const vy2 = Number(y2.val);
    if (![vx1, vx2, vy1, vy2].every(Number.isFinite)) return null;
    const x = vx1 + ((px - x1.px) / (x2.px - x1.px)) * (vx2 - vx1);
    const y = vy1 + ((py - y1.py) / (y2.py - y1.py)) * (vy2 - vy1);
    return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) };
  };

  const handleSave = () => {
    if (!isCalibrated || points.length === 0) return;
    const cols = ['Point', xName.trim() || 'X_value', yName.trim() || 'Y_value'];
    const rows: DatasetRow[] = [];
    points.forEach((pt, idx) => {
      const c = convertPoint(pt.px, pt.py);
      if (c) {
        rows.push({
          __rowIndex: idx + 1,
          [cols[0]]: pt.label,
          [cols[1]]: c.x,
          [cols[2]]: c.y,
        });
      }
    });
    if (rows.length === 0) return;
    const tbl: DataTableAsset = {
      id: `user_dig_${Date.now()}`,
      name: tableName.trim() || 'Digitised Figure [DIG]',
      fileName: 'interactive_digitiser.svg',
      provenance: 'digitised',
      description: `Visually extracted (${rows.length} points) using 4-point axis calibration in VeriStat Lab. Tagged [DIG] — not raw experimental data.`,
      mappedTargets: ['Digitised extraction'],
      columns: cols,
      rows,
      profiles: profileColumns(cols, rows),
    };
    onSaveDigitisedTable(tbl);
  };

  const stepPrompt: Record<CalStep, string> = {
    x1: 'Step 1 of 4: Click a known left point (X₁) on the horizontal axis.',
    x2: 'Step 2 of 4: Click a known right point (X₂) on the horizontal axis.',
    y1: 'Step 3 of 4: Click a known bottom point (Y₁) on the vertical axis.',
    y2: 'Step 4 of 4: Click a known top point (Y₂) on the vertical axis.',
    pick: 'Calibrated! Enter axis numeric values on the right, then click data markers to extract (X, Y) coordinates.',
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          {referenceFigures.length > 0 && (
            <label className="text-xs text-slate-700 space-y-1">
              <span className="block font-mono uppercase text-[10px] text-slate-500">Study Reference Figure</span>
              <select
                value={referenceFigures.some((f) => f.url === imageUrl) ? imageUrl : ''}
                onChange={(e) => {
                  const found = referenceFigures.find((f) => f.url === e.target.value);
                  if (found) {
                    setImageUrl(found.url);
                    setTableName(`${found.label} [DIG]`);
                    resetCalibration();
                  }
                }}
                className="border border-slate-300 rounded-md px-2.5 py-1.5 text-xs bg-white min-w-[220px]"
              >
                <option value="">Select study figure...</option>
                {referenceFigures.map((f) => (
                  <option key={f.id} value={f.url}>
                    {f.label} — {f.title.slice(0, 42)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            Upload PNG / JPG
            <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
          </label>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={resetCalibration}
            className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs px-2.5 py-1.5 rounded-md"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Recalibrate
          </button>
          <button
            type="button"
            onClick={() => setPoints((p) => p.slice(0, -1))}
            disabled={points.length === 0}
            className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs px-2.5 py-1.5 rounded-md disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Undo Point
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Interactive Canvas */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-md p-3 space-y-2">
          <div className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded px-3 py-2">
            <Crosshair className="w-3.5 h-3.5 text-blue-700 shrink-0" />
            <span>{stepPrompt[step]}</span>
          </div>

          {imageUrl ? (
            <div ref={containerRef} className="relative border border-slate-200 rounded overflow-hidden bg-slate-50">
              <img
                src={imageUrl}
                alt="Figure to digitise"
                onLoad={(e) => {
                  const im = e.currentTarget;
                  if (im.naturalWidth && im.naturalHeight) {
                    setImgDim({ w: im.naturalWidth, h: im.naturalHeight });
                  }
                }}
                className="w-full h-auto block pointer-events-none select-none"
              />
              <svg
                viewBox={`0 0 ${imgDim.w} ${imgDim.h}`}
                onClick={handleImageClick}
                className="absolute inset-0 w-full h-full cursor-crosshair"
                role="application"
                aria-label="Figure axis calibration and point picker"
              >
                {x1 && (
                  <g>
                    <line x1={x1.px} y1={0} x2={x1.px} y2={imgDim.h} stroke="#1D4ED8" strokeWidth={1.5} strokeDasharray="6 4" opacity={0.5} />
                    <circle cx={x1.px} cy={x1.py} r={Math.max(5, imgDim.w * 0.005)} fill="#1D4ED8" stroke="#FFFFFF" strokeWidth={2} />
                    <text x={x1.px + 8} y={x1.py - 8} fontSize={Math.max(14, imgDim.w * 0.014)} fontWeight={700} fill="#1D4ED8">X₁</text>
                  </g>
                )}
                {x2 && (
                  <g>
                    <line x1={x2.px} y1={0} x2={x2.px} y2={imgDim.h} stroke="#1D4ED8" strokeWidth={1.5} strokeDasharray="6 4" opacity={0.5} />
                    <circle cx={x2.px} cy={x2.py} r={Math.max(5, imgDim.w * 0.005)} fill="#1D4ED8" stroke="#FFFFFF" strokeWidth={2} />
                    <text x={x2.px + 8} y={x2.py - 8} fontSize={Math.max(14, imgDim.w * 0.014)} fontWeight={700} fill="#1D4ED8">X₂</text>
                  </g>
                )}
                {y1 && (
                  <g>
                    <line x1={0} y1={y1.py} x2={imgDim.w} y2={y1.py} stroke="#047857" strokeWidth={1.5} strokeDasharray="6 4" opacity={0.5} />
                    <circle cx={y1.px} cy={y1.py} r={Math.max(5, imgDim.w * 0.005)} fill="#047857" stroke="#FFFFFF" strokeWidth={2} />
                    <text x={y1.px + 8} y={y1.py - 8} fontSize={Math.max(14, imgDim.w * 0.014)} fontWeight={700} fill="#047857">Y₁</text>
                  </g>
                )}
                {y2 && (
                  <g>
                    <line x1={0} y1={y2.py} x2={imgDim.w} y2={y2.py} stroke="#047857" strokeWidth={1.5} strokeDasharray="6 4" opacity={0.5} />
                    <circle cx={y2.px} cy={y2.py} r={Math.max(5, imgDim.w * 0.005)} fill="#047857" stroke="#FFFFFF" strokeWidth={2} />
                    <text x={y2.px + 8} y={y2.py - 8} fontSize={Math.max(14, imgDim.w * 0.014)} fontWeight={700} fill="#047857">Y₂</text>
                  </g>
                )}
                {points.map((pt, idx) => (
                  <g key={idx}>
                    <circle cx={pt.px} cy={pt.py} r={Math.max(5, imgDim.w * 0.0048)} fill="#DC2626" stroke="#FFFFFF" strokeWidth={2} />
                    <text x={pt.px + 7} y={pt.py - 6} fontSize={Math.max(12, imgDim.w * 0.012)} fontWeight={700} fill="#B91C1C">
                      {idx + 1}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          ) : (
            <div className="py-20 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded">
              Select a study reference figure above or upload a PNG/JPG image to calibrate axes.
            </div>
          )}
          <p className="text-[11px] text-amber-700 font-mono">
            PROVENANCE POLICY: Every dataset saved from this tool is tagged [DIG] (digitised visual extraction) so it is never confused with raw experimental replicates.
          </p>
        </div>

        {/* Calibration Values & Extracted Table */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-md p-4 space-y-4">
          <div className="space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">Axis Calibration Values</div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-0.5">
                <span className="text-blue-700 font-mono text-[11px]">X₁ value</span>
                <input
                  type="number"
                  step="any"
                  value={x1?.val ?? ''}
                  disabled={!x1}
                  onChange={(e) => x1 && setX1({ ...x1, val: e.target.value })}
                  placeholder="Click X₁"
                  className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-xs disabled:bg-slate-50"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-blue-700 font-mono text-[11px]">X₂ value</span>
                <input
                  type="number"
                  step="any"
                  value={x2?.val ?? ''}
                  disabled={!x2}
                  onChange={(e) => x2 && setX2({ ...x2, val: e.target.value })}
                  placeholder="Click X₂"
                  className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-xs disabled:bg-slate-50"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-emerald-700 font-mono text-[11px]">Y₁ value</span>
                <input
                  type="number"
                  step="any"
                  value={y1?.val ?? ''}
                  disabled={!y1}
                  onChange={(e) => y1 && setY1({ ...y1, val: e.target.value })}
                  placeholder="Click Y₁"
                  className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-xs disabled:bg-slate-50"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-emerald-700 font-mono text-[11px]">Y₂ value</span>
                <input
                  type="number"
                  step="any"
                  value={y2?.val ?? ''}
                  disabled={!y2}
                  onChange={(e) => y2 && setY2({ ...y2, val: e.target.value })}
                  placeholder="Click Y₂"
                  className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-xs disabled:bg-slate-50"
                />
              </label>
            </div>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
            <label className="block space-y-0.5">
              <span className="font-mono uppercase text-[10px] text-slate-500">Output Table Name</span>
              <input
                type="text"
                value={tableName}
                onChange={(e) => setTableName(e.target.value)}
                className="w-full border border-slate-300 rounded px-2 py-1 text-xs"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-0.5">
                <span className="font-mono uppercase text-[10px] text-slate-500">X Column</span>
                <input
                  type="text"
                  value={xName}
                  onChange={(e) => setXName(e.target.value)}
                  className="w-full border border-slate-300 rounded px-2 py-1 text-xs font-mono"
                />
              </label>
              <label className="space-y-0.5">
                <span className="font-mono uppercase text-[10px] text-slate-500">Y Column</span>
                <input
                  type="text"
                  value={yName}
                  onChange={(e) => setYName(e.target.value)}
                  className="w-full border border-slate-300 rounded px-2 py-1 text-xs font-mono"
                />
              </label>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-3">
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-1.5">
              Extracted Points ({points.length})
            </div>
            <div className="max-h-48 overflow-y-auto border border-slate-200 rounded">
              <table className="w-full text-[11px] font-mono tabular-nums">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <th className="py-1 px-2 text-left">#</th>
                    <th className="py-1 px-2 text-right">{xName}</th>
                    <th className="py-1 px-2 text-right">{yName}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {points.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-4 text-center text-slate-400">
                        No points clicked yet
                      </td>
                    </tr>
                  ) : (
                    points.map((pt, i) => {
                      const c = convertPoint(pt.px, pt.py);
                      return (
                        <tr key={i}>
                          <td className="py-1 px-2 text-slate-500">{i + 1}</td>
                          <td className="py-1 px-2 text-right">{c ? c.x : '—'}</td>
                          <td className="py-1 px-2 text-right">{c ? c.y : '—'}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSave}
            disabled={!isCalibrated || points.length === 0}
            className="w-full inline-flex items-center justify-center gap-1.5 bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-xs font-medium px-3 py-2 rounded-md transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            Save as [DIG] Dataset Table
          </button>
        </div>
      </div>
    </div>
  );
};
