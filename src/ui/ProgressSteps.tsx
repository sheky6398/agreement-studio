import React from 'react';
import { AlertCircle, Check } from 'lucide-react';
import type { ImportStepStatus } from '../model/types';
import { cn } from '../lib/cn';

export interface ProgressStepItem {
  key: string;
  label: string;
  status: ImportStepStatus;
  detail?: string;
}

export interface ProgressStepsProps {
  steps: ProgressStepItem[];
  className?: string;
}

export const ProgressSteps: React.FC<ProgressStepsProps> = ({
  steps,
  className,
}) => {
  return (
    <ol className={cn('as-steps', className)}>
      {steps.map((step, index) => (
        <li
          key={step.key}
          className={cn('as-step', `as-step--${step.status}`)}
          aria-current={step.status === 'active' ? 'step' : undefined}
        >
          <span className="as-step__marker" aria-hidden="true">
            {step.status === 'done' ? (
              <Check size={15} strokeWidth={2.5} />
            ) : step.status === 'active' ? (
              <span className="as-spinner" style={{ width: 14, height: 14 }} />
            ) : step.status === 'error' ? (
              <AlertCircle size={15} strokeWidth={2.2} />
            ) : (
              <span className="tabular-nums">{index + 1}</span>
            )}
          </span>
          <div className="as-step__content">
            <div className="as-step__label">{step.label}</div>
            {step.detail ? (
              <div className="as-step__detail">{step.detail}</div>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
};
