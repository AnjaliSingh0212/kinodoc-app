import { ShieldWarning } from '@phosphor-icons/react';

export function SyntheticDemoBanner() {
  return (
    <div className="kd-demo-strip" role="note" aria-label="Synthetic demonstration notice">
      <div className="kd-demo-strip__inner">
        <span className="kd-demo-strip__badge">
          <ShieldWarning size={12} weight="bold" />
          SYNTHETIC DEMO
        </span>
        <span className="kd-demo-strip__text">
          Fictional eligibility rules &amp; sample citizen records for demonstration only — not an
          official government portal.
        </span>
      </div>
    </div>
  );
}
