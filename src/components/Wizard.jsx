import React from 'react';
import './Wizard.css';
import Icon from './Icon';

/**
 * Numbered step bar for multi-step pages (Syllabus, Quiz Creation).
 *
 *   <WizardStepper steps={[{ label, hint? }]} current={index} onSelect={(i) => …} isDisabled={(i) => bool} />
 *
 * Steps before `current` show a check. `onSelect` decides whether moving
 * there is allowed (e.g. validation before going forward).
 */
export function WizardStepper({ steps, current, onSelect, isDisabled }) {
  return (
    <nav className="wz-stepper" aria-label="Wizard steps" style={{ '--wz-count': steps.length }}>
      {steps.map((s, i) => {
        const state = i === current ? 'current' : i < current ? 'done' : '';
        return (
          <button
            key={s.key ?? s.label}
            type="button"
            className={`wz-step ${state}`}
            aria-current={i === current ? 'step' : undefined}
            disabled={isDisabled ? isDisabled(i) : false}
            onClick={() => onSelect(i)}
          >
            <span className="wz-step-num">{i < current ? <Icon className="ti ti-check" /> : i + 1}</span>
            <span className="wz-step-copy">
              <span className="wz-step-label">{s.label}</span>
              {s.hint && <span className="wz-step-hint">{s.hint}</span>}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

/**
 * The dark navigator pinned to the bottom: Back, "Step n of m", then the
 * step's actions (children). Buttons use `wz-btn` + ghost | primary | secondary.
 */
export function WizardFooter({ current, total, onBack, backLabel = 'Back', children }) {
  return (
    <div className="wz-footer">
      <button type="button" className="wz-btn ghost" disabled={current === 0} onClick={onBack}>
        <Icon className="ti ti-arrow-left" /> {backLabel}
      </button>
      <span className="wz-footer-step">Step {current + 1} of {total}</span>
      <div className="wz-footer-actions">{children}</div>
    </div>
  );
}
