import type { InputHTMLAttributes, ReactNode } from 'react';
import { companies, displayDate, type Details, type Issues, type ReceiptType } from './receipts.ts';

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  id: string;
  label: string;
  error?: string;
  help?: string;
  hideLabel?: boolean;
  wide?: boolean;
};

export function Field({ id, label, error, help, hideLabel, wide, ...input }: FieldProps) {
  const describedBy = [error && `${id}-error`, help && `${id}-help`].filter(Boolean).join(' ');
  return (
    <div className={`field${wide ? ' field-wide' : ''}`}>
      <label className={hideLabel ? 'sr-only' : undefined} htmlFor={id}>{label}</label>
      <input {...input} id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy || undefined} />
      {error && <p className="field-error" id={`${id}-error`}>{error}</p>}
      {help && <p className="field-help" id={`${id}-help`}>{help}</p>}
    </div>
  );
}

export function DetailsList({ children }: { children: ReactNode }) {
  return <dl className="details-list">{children}</dl>;
}

export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

export function ReceiptDetails({ details, type, issues, onType, onDetails }: {
  details: Details;
  type: ReceiptType;
  issues: Issues;
  onType: (type: ReceiptType) => void;
  onDetails: (details: Details) => void;
}) {
  const typeLabel = type === 'delivery' ? 'Delivery' : 'Counter';
  return (
    <div className="details-layout">
      <section className="surface details-panel" aria-labelledby="step-heading">
        <h2 id="step-heading" tabIndex={-1}>Receipt details</h2>
        <fieldset className="receipt-types">
          <legend>Receipt type</legend>
          <div className="type-options">
            <label className="type-option">
              <input className="sr-only" type="radio" name="receipt-type" checked={type === 'delivery'} onChange={() => onType('delivery')} />
              <span><strong>Delivery</strong><small>Stocks and sizes</small></span>
            </label>
            <label className="type-option">
              <input className="sr-only" type="radio" name="receipt-type" checked={type === 'counter'} onChange={() => onType('counter')} />
              <span><strong>Counter</strong><small>Prices and totals</small></span>
            </label>
          </div>
        </fieldset>
        <div className="details-fields">
          <div className="field">
            <label htmlFor="company">{type === 'delivery' ? 'Deliver to' : 'To'}</label>
            <select id="company" value={details.company} onChange={(event) => onDetails({ ...details, company: event.target.value as Details['company'] })}
              aria-invalid={issues.company ? true : undefined} aria-describedby={issues.company ? 'company-error' : undefined}>
              <option value="">Select a company</option>
              {companies.map((company) => <option key={company}>{company}</option>)}
            </select>
            {issues.company && <p className="field-error" id="company-error">{issues.company}</p>}
          </div>
          <Field id="from" label="From" value={details.from} error={issues.from} onChange={(event) => onDetails({ ...details, from: event.target.value })} />
          <Field id="date" label="Date" type="date" value={details.date} error={issues.date} onChange={(event) => onDetails({ ...details, date: event.target.value })} />
          <Field id="receipt-number" label="Receipt No." value="Automatic" readOnly />
          <Field id="received-by" label="Received By (optional)" value={details.receivedBy} wide onChange={(event) => onDetails({ ...details, receivedBy: event.target.value })} />
        </div>
      </section>
      <aside className="surface at-a-glance" aria-labelledby="glance-heading">
        <h2 id="glance-heading">Receipt at a glance</h2>
        <DetailsList>
          <Detail label="Type">{typeLabel}</Detail>
          <Detail label="Company">{details.company || 'Select a company'}</Detail>
          <Detail label="Date">{displayDate(details.date)}</Detail>
          <Detail label="Receipt No.">Automatic</Detail>
        </DetailsList>
        <p className="muted">Assigned when you generate the PDF.</p>
      </aside>
    </div>
  );
}
