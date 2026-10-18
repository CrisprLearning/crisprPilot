import React, { useCallback, useRef, useState } from 'react';
import Icon from './Icon';
import { COMPRESSION_LEVELS, DEFAULT_COMPRESSION_LEVEL, compressPdf, countPdfPages, previewPdf } from '../lib/pdfCompress';
import { watermarkPdf } from '../lib/pdfWatermark';
import { MAX_ORIGINAL_PDF_BYTES, MAX_PDF_BYTES, formatBytes, validateClassNotePdf } from '../lib/classNotesApi';

/**
 * PDF prep for uploads: pick a PDF, compress it, optionally watermark it, and
 * see the resulting size against the ideal/max limits. Same pipeline, limits
 * and look (.cn-* classes) as "Upload a class note" on /class-notes, packaged
 * so other upload forms can offer it.
 *
 *   const prep = usePdfPrep({ onError: (title, message) => showToast('error', title, message) });
 *   <PdfPrepPanel prep={prep} onPicked={(file) => ...} />
 *   prep.file  -> the processed File to upload (null until ready)
 *
 * Optional extras for callers that check the file further:
 *   usePdfPrep({ onReady: async (file, { isCurrent }) => ... })
 *     runs once the processed file is within the limit; the panel stays busy
 *     until it settles, and returning false (or throwing) drops the file.
 *     `isCurrent()` turns false once a newer run or a clear supersedes it.
 *   <PdfPrepPanel readyLabel="Checking…" extraVerdict={{ tone, text, showSize, icon }} />
 *     the busy text while onReady runs, and a verdict that overrides the size
 *     verdict (after the blocked / over-sized ones) when the file is ready.
 */

export const IDEAL_PDF_BYTES = 5 * 1024 * 1024;
const METER_MAX_BYTES = 20 * 1024 * 1024;
const meterPos = (bytes) => `${Math.min(100, Math.max(0, (bytes / METER_MAX_BYTES) * 100))}%`;
const LEVEL_OPTIONS = [...COMPRESSION_LEVELS, { id: 'none', label: 'None', hint: 'Upload the original as it is' }];

export function usePdfPrep({ onError, onReady } = {}) {
  // `original` is the picked PDF; `file` is what will be uploaded.
  const [original, setOriginal] = useState(null);
  const [pageCount, setPageCount] = useState(null);
  const [level, setLevelState] = useState(DEFAULT_COMPRESSION_LEVEL);
  const [watermark, setWatermarkState] = useState(false);
  // { status: 'busy' | 'done' | 'skipped' | 'failed', done, total, estimate, result,
  //   watermark: 'busy' | 'done', checking, tooLarge, blocked }
  const [state, setState] = useState(null);
  const [file, setFile] = useState(null);
  const runRef = useRef(0);
  const originalRef = useRef(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const report = (title, message) => onErrorRef.current && onErrorRef.current(title, message);

  // Compress at `lvl` ('none' keeps the original), watermark when asked, then
  // check the size. A newer run supersedes an older one.
  const prepare = useCallback(async (picked, lvl, wm) => {
    const run = ++runRef.current;
    setFile(null);
    let output = picked;

    if (lvl === 'none') {
      setState({ status: 'skipped' });
    } else {
      setState({ status: 'busy', done: 0, total: 0, estimate: picked.size });
      try {
        const result = await compressPdf(picked, {
          level: lvl,
          onProgress: (done, total, estimate) => {
            if (run === runRef.current) setState({ status: 'busy', done, total, estimate });
          },
        });
        if (run !== runRef.current) return;
        if (result.size < picked.size) output = new File([result.blob], picked.name, { type: 'application/pdf' });
        setState({ status: 'done', result });
      } catch (err) {
        if (run !== runRef.current) return;
        setState({ status: 'failed', message: err?.name === 'EncryptedPDFError' ? 'This PDF is password-protected, so it can’t be compressed here.' : 'This PDF couldn’t be compressed.' });
      }
    }
    if (run !== runRef.current) return;

    if (wm) {
      setState((s) => ({ ...s, watermark: 'busy' }));
      try {
        output = new File([await watermarkPdf(output)], picked.name, { type: 'application/pdf' });
      } catch (err) {
        if (run !== runRef.current) return;
        const blocked = err?.name === 'EncryptedPDFError'
          ? 'This PDF is password-protected, so the watermark can’t be added. Pick “No” or use an unprotected copy.'
          : 'The watermark couldn’t be added to this PDF. Pick “No” to upload it without one.';
        setState((s) => ({ ...s, watermark: null, blocked }));
        report('Watermark failed', blocked);
        return;
      }
      if (run !== runRef.current) return;
      setState((s) => ({ ...s, watermark: 'done' }));
    }

    if (output.size > MAX_PDF_BYTES) {
      const advice = lvl === 'none' ? 'pick a compression level'
        : lvl === 'extreme' ? 'split the PDF into parts'
          : 'try Extreme compression';
      setState((s) => ({ ...s, tooLarge: { size: output.size, advice } }));
      report('Still too large', `${formatBytes(output.size)} is over the 15 MB limit — ${advice}.`);
      return;
    }
    setFile(output);

    if (onReadyRef.current) {
      setState((s) => ({ ...s, checking: true }));
      let ok;
      try {
        ok = (await onReadyRef.current(output, { isCurrent: () => run === runRef.current })) !== false;
      } catch {
        ok = false;
      }
      if (run !== runRef.current) return;
      setState((s) => ({ ...s, checking: false }));
      if (!ok) setFile(null);
    }
  }, []);

  const accept = useCallback((picked) => {
    if (!picked) return false;
    const error = validateClassNotePdf(picked, { maxBytes: MAX_ORIGINAL_PDF_BYTES });
    if (error) {
      report('Cannot use this file', error);
      return false;
    }
    setOriginal(picked);
    originalRef.current = picked;
    setPageCount(null);
    countPdfPages(picked)
      .then((n) => { if (originalRef.current === picked) setPageCount(n); })
      .catch(() => {});
    prepare(picked, level, watermark);
    return true;
  }, [level, watermark, prepare]);

  const setLevel = useCallback((lvl) => {
    setLevelState(lvl);
    if (originalRef.current) prepare(originalRef.current, lvl, watermark);
  }, [watermark, prepare]);

  const setWatermark = useCallback((wm) => {
    setWatermarkState(wm);
    if (originalRef.current) prepare(originalRef.current, level, wm);
  }, [level, prepare]);

  const clear = useCallback(() => {
    runRef.current += 1;
    setOriginal(null);
    originalRef.current = null;
    setPageCount(null);
    setState(null);
    setFile(null);
  }, []);

  const reset = useCallback(() => {
    clear();
    setLevelState(DEFAULT_COMPRESSION_LEVEL);
    setWatermarkState(false);
  }, [clear]);

  const preparing = state?.status === 'busy' || state?.watermark === 'busy' || !!state?.checking;

  return { original, pageCount, level, watermark, state, file, preparing, accept, setLevel, setWatermark, clear, reset };
}

export default function PdfPrepPanel({ prep, onPicked, onPreviewBlocked, disabled = false, readyLabel = 'Checking…', extraVerdict = null }) {
  const inputRef = useRef(null);
  const [dragOver, setDragOver] = useState(false);
  const { original, pageCount, level, watermark, state, file, preparing } = prep;

  function take(picked) {
    if (prep.accept(picked) && onPicked) onPicked(picked);
  }

  function preview(blob) {
    if (!previewPdf(blob) && onPreviewBlocked) onPreviewBlocked();
  }

  const dropHandlers = {
    onDragOver: (e) => { e.preventDefault(); if (!disabled) setDragOver(true); },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false); },
    onDrop: (e) => { e.preventDefault(); setDragOver(false); if (!disabled) take(e.dataTransfer.files?.[0]); },
  };

  const input = (
    <input
      ref={inputRef}
      type="file"
      accept="application/pdf,.pdf"
      style={{ display: 'none' }}
      onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }}
    />
  );

  if (!original) {
    return (
      <div className="pdf-prep" {...dropHandlers}>
        {input}
        <div
          className={`cn-dropzone pdf-prep-dropzone${dragOver ? ' is-dragover' : ''}`}
          role="button"
          tabIndex={0}
          onClick={() => !disabled && inputRef.current?.click()}
          onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !disabled) { e.preventDefault(); inputRef.current?.click(); } }}
        >
          <Icon className="ti ti-cloud-up" />
          <h4>Drop a PDF here or click to browse</h4>
          <p>PDF, up to 100 MB</p>
        </div>
      </div>
    );
  }

  // The size the upload will have; while compressing it follows the running estimate.
  let finalSize = original.size;
  if (state?.status === 'busy') finalSize = state.estimate ?? finalSize;
  else if (file) finalSize = file.size;
  else if (state?.tooLarge) finalSize = state.tooLarge.size;
  else if (state?.status === 'done') finalSize = Math.min(state.result.size, finalSize);

  let busyLabel = '';
  if (state?.status === 'busy') busyLabel = state.total ? `Compressing… image ${state.done} of ${state.total}` : 'Compressing…';
  else if (state?.watermark === 'busy') busyLabel = 'Adding the watermark…';
  else if (state?.checking) busyLabel = readyLabel;

  let verdict;
  if (preparing) verdict = { tone: 'busy', text: busyLabel, showSize: true, icon: null };
  else if (state?.blocked) verdict = { tone: 'error', text: state.blocked, showSize: false, icon: 'ti-alert' };
  else if (state?.tooLarge || finalSize > MAX_PDF_BYTES) verdict = { tone: 'error', text: 'Over sized', showSize: true, icon: 'ti-alert' };
  else if (extraVerdict) verdict = extraVerdict;
  else if (finalSize <= IDEAL_PDF_BYTES) verdict = { tone: 'ok', text: 'Ideal size', showSize: true, icon: 'ti-check' };
  else verdict = { tone: 'warn', text: 'Above ideal size', showSize: true, icon: 'ti-check' };
  const meterTone = finalSize <= IDEAL_PDF_BYTES ? 'ok' : finalSize <= MAX_PDF_BYTES ? 'warn' : 'error';
  const locked = disabled || preparing;

  return (
    <div className="pdf-prep" {...dropHandlers}>
      {input}
      <div className={`cn-file-panel${dragOver ? ' is-dragover' : ''}`}>
        <div className="cn-file-row">
          <Icon className="fa fa-file-pdf-o" />
          <div className="cn-file-row-text">
            <span className="cn-file-name" title={original.name}>{original.name}</span>
            <span className="cn-file-sub">Original · {formatBytes(original.size)}{pageCount ? ` · ${pageCount} page${pageCount === 1 ? '' : 's'}` : ''}</span>
          </div>
          <button type="button" className="cn-link-btn" onClick={() => inputRef.current?.click()} disabled={disabled}>Replace</button>
          <button type="button" className="cn-file-remove" onClick={prep.clear} disabled={disabled} title="Remove file" aria-label="Remove file">
            <Icon className="ti ti-close" />
          </button>
        </div>

        <div className="cn-options-row">
          <div className="cn-option">
            <span className="cn-option-label" id="pdf-prep-compression-label">Compression</span>
            <div className="cn-compress-box">
              <div className="cn-segmented" role="radiogroup" aria-labelledby="pdf-prep-compression-label">
                {LEVEL_OPTIONS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    role="radio"
                    aria-checked={level === l.id}
                    className={`cn-segment${level === l.id ? ' is-active' : ''}`}
                    onClick={() => { if (level !== l.id) prep.setLevel(l.id); }}
                    disabled={locked}
                    title={l.hint}
                  >
                    {l.label.replace(' compression', '')}
                  </button>
                ))}
              </div>
              <div className="cn-meter" aria-hidden="true">
                <div className="cn-meter-track">
                  <span className="cn-meter-zone is-ideal" style={{ width: meterPos(IDEAL_PDF_BYTES) }} />
                  <span className="cn-meter-zone is-ok" style={{ width: `calc(${meterPos(MAX_PDF_BYTES)} - ${meterPos(IDEAL_PDF_BYTES)})` }} />
                  <span className="cn-meter-zone is-over" />
                  {finalSize < original.size ? <span className="cn-meter-marker is-start" style={{ left: meterPos(original.size) }} title={`Original ${formatBytes(original.size)}`} /> : null}
                  <span className={`cn-meter-marker is-now is-${meterTone}`} style={{ left: meterPos(finalSize) }} />
                </div>
                <div className="cn-meter-scale">
                  <span style={{ left: meterPos(IDEAL_PDF_BYTES) }}>5 MB ideal</span>
                  <span style={{ left: meterPos(MAX_PDF_BYTES) }}>15 MB max</span>
                </div>
              </div>
            </div>
          </div>
          <div className="cn-option">
            <span className="cn-option-label" id="pdf-prep-watermark-label">Watermark</span>
            <div className="cn-segmented" role="radiogroup" aria-labelledby="pdf-prep-watermark-label" title="A faint Crispr Learning logo and name on every page">
              {[{ value: false, label: 'No' }, { value: true, label: 'Yes' }].map((o) => (
                <button
                  key={o.label}
                  type="button"
                  role="radio"
                  aria-checked={watermark === o.value}
                  className={`cn-segment${watermark === o.value ? ' is-active' : ''}`}
                  onClick={() => { if (watermark !== o.value) prep.setWatermark(o.value); }}
                  disabled={locked}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className={`cn-size-line is-${verdict.tone}`} role={preparing ? 'status' : undefined}>
          <span className="cn-size-verdict">{verdict.text}</span>
          {verdict.showSize ? <strong className="cn-size-value">{formatBytes(finalSize)}</strong> : null}
          {verdict.icon ? <Icon className={`cn-size-icon ti ${verdict.icon}`} /> : null}
          {file && !preparing ? (
            <>
              <button type="button" className="cn-preview-btn" onClick={() => preview(file)} title="Open the file students will get">
                View File
              </button>
              <button type="button" className="cn-link-btn" onClick={() => preview(original)} title={`Open the file you picked (${formatBytes(original.size)})`}>
                See Original
              </button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
