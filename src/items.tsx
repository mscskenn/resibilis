import { useId, type ReactNode } from 'react';
import { Field } from './fields.tsx';
import {
  counterAmounts, createItem, createSize, createStock, formatMoney, itemHasData, normalizeMoney, reviewDraft, sizeHasData, stockHasData,
  type CounterDraft, type CounterItem, type DeliveryDraft, type Issues, type SizeRow, type Stock,
} from './receipts.ts';

export type ItemView = 'grid' | 'cards';
export type ConfirmRemoval = (populated: boolean, heading: string, action: string, run: () => void) => void;

const sizeFields = [
  { key: 'size', label: 'Size' },
  { key: 'quantity', label: 'Quantity', numeric: true },
  { key: 'sacks', label: 'No. of Sacks', numeric: true, whole: true },
  { key: 'unfinished', label: 'No. of Unfinished', numeric: true, whole: true },
] as const;

const counterFields = [
  { key: 'description', label: 'Description' },
  { key: 'size', label: 'Size' },
  { key: 'c', label: 'C#' },
  { key: 'dr', label: 'DR#' },
  { key: 'quantity', label: 'Quantity', numeric: true },
  { key: 'price', label: 'Price', numeric: true },
  { key: 'amount', label: 'Amount', numeric: true },
] as const;

export function ItemHeading({ delivery, view, onView }: { delivery: boolean; view: ItemView; onView: (view: ItemView) => void }) {
  return (
    <header className="item-heading">
      <div>
        <h2 id="step-heading" tabIndex={-1}>{delivery ? 'Stocks and sizes' : 'Line items'}</h2>
        <p className="muted">{delivery ? 'One stock per receipt' : 'One receipt per item'}</p>
      </div>
      <div className="view-switch" role="group" aria-label="Items layout">
        {(['grid', 'cards'] as const).map((option) => (
          <button type="button" key={option} className="button utility" aria-pressed={view === option} onClick={() => onView(option)}>
            {option === 'grid' ? 'Grid' : 'Cards'}
          </button>
        ))}
      </div>
    </header>
  );
}

function ItemsGrid({ label, columns, children, counter = false }: { label: string; columns: string[]; children: ReactNode; counter?: boolean }) {
  return (
    <div className="table-scroll editable-scroll" role="region" tabIndex={0} aria-label={label}>
      <table className={counter ? 'editable-table counter-grid' : 'editable-table size-grid'}>
        <thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}<th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function SizeFields({ row, issues, onChange, grid }: { row: SizeRow; issues: Issues; onChange: (row: SizeRow) => void; grid: boolean }) {
  return sizeFields.map((field) => {
    const id = `size-${row.id}-${field.key}`;
    const numeric = 'numeric' in field;
    const input = <Field id={id} label={field.label} value={row[field.key]} error={issues[id]} hideLabel={grid}
      inputMode={numeric ? ('whole' in field ? 'numeric' : 'decimal') : undefined}
      className={numeric ? 'numeric' : undefined} onChange={(event) => onChange({ ...row, [field.key]: event.target.value })} />;
    return grid ? <td key={field.key}>{input}</td> : <div key={field.key}>{input}</div>;
  });
}

function StockEditor({ stock, number, view, issues, onChange, onRemove, confirm }: {
  stock: Stock; number: number; view: ItemView; issues: Issues; onChange: (value: Stock) => void;
  onRemove: () => void; confirm: ConfirmRemoval;
}) {
  const titleId = useId();

  function sizeControls(row: SizeRow, index: number, grid: boolean) {
    const update = (value: SizeRow) => onChange({ ...stock, sizes: stock.sizes.map((size) => size.id === row.id ? value : size) });
    const remove = <button type="button" className="button utility remove" aria-label={`Remove size ${index + 1} from stock ${number}`} onClick={() => {
      confirm(sizeHasData(row), 'Remove this size?', 'Remove size', () => {
        const sizes = stock.sizes.filter((size) => size.id !== row.id);
        onChange({ ...stock, sizes: sizes.length ? sizes : [createSize()] });
      });
    }}>Remove</button>;
    const fields = <SizeFields row={row} issues={issues} onChange={update} grid={grid} />;
    return grid
      ? <tr key={row.id}>{fields}<td>{remove}</td></tr>
      : <fieldset className="size-card" key={row.id}><legend>Size {index + 1}</legend><div className="pair-grid">{fields}</div>{remove}</fieldset>;
  }

  return (
    <section className="entry-card" aria-labelledby={titleId}>
      <h3 id={titleId}>Stock {number}</h3>
      <div className="stock-fields">
        {([{ key: 'stock', label: 'Stock#' }, { key: 'c', label: 'C#' }, { key: 'dr', label: 'DR#' }] as const).map(({ key, label }) => {
          const id = `stock-${stock.id}-${key}`;
          return <Field id={id} key={key} label={label} value={stock[key]} error={issues[id]} wide={key === 'stock'}
            onChange={(event) => onChange({ ...stock, [key]: event.target.value })} />;
        })}
      </div>
      {view === 'grid'
        ? <ItemsGrid label={`Sizes for stock ${number}`} columns={sizeFields.map((field) => field.label)}>{stock.sizes.map((row, index) => sizeControls(row, index, true))}</ItemsGrid>
        : <div className="size-list">{stock.sizes.map((row, index) => sizeControls(row, index, false))}</div>}
      <div className="entry-actions">
        <button type="button" className="button utility" onClick={() => onChange({ ...stock, sizes: [...stock.sizes, createSize()] })}>Add size</button>
        <button type="button" className="button utility remove" onClick={() => confirm(stockHasData(stock), 'Remove this stock?', 'Remove stock', onRemove)}>Remove stock</button>
      </div>
    </section>
  );
}

export function DeliveryItems({ draft, view, issues, onChange, confirm }: {
  draft: DeliveryDraft; view: ItemView; issues: Issues; onChange: (draft: DeliveryDraft) => void; confirm: ConfirmRemoval;
}) {
  return (
    <>
      <div className="entry-list">
        {draft.stocks.map((stock, index) => <StockEditor stock={stock} number={index + 1} key={stock.id} view={view} issues={issues} confirm={confirm}
          onChange={(value) => onChange({ ...draft, stocks: draft.stocks.map((entry) => entry.id === stock.id ? value : entry) })}
          onRemove={() => {
            const stocks = draft.stocks.filter((entry) => entry.id !== stock.id);
            onChange({ ...draft, stocks: stocks.length ? stocks : [createStock()] });
          }} />)}
      </div>
      <button type="button" className="button add-stock" onClick={() => onChange({ ...draft, stocks: [...draft.stocks, createStock()] })}>Add stock</button>
    </>
  );
}

function CounterFields({ item, issues, onChange, grid }: { item: CounterItem; issues: Issues; onChange: (item: CounterItem) => void; grid: boolean }) {
  const amounts = counterAmounts(item);
  return counterFields.map((field) => {
    const { key, label } = field;
    const id = `item-${item.id}-${key}`;
    const numeric = 'numeric' in field;
    const priceField = key === 'price' || key === 'amount';
    const calculated = key === 'amount' && amounts.calculated !== undefined ? formatMoney(amounts.calculated) : undefined;
    const input = <Field id={id} label={label} value={item[key]} error={issues[id]} hideLabel={grid}
      placeholder={calculated} inputMode={numeric ? 'decimal' : undefined} className={numeric ? 'numeric' : undefined}
      help={calculated ? (amounts.overridden ? `Override. Calculated amount ${calculated}.` : `Calculated amount ${calculated}.`) : undefined}
      onChange={(event) => onChange({ ...item, [key]: event.target.value })}
      onBlur={priceField ? (event) => {
        const normalized = normalizeMoney(event.currentTarget.value);
        if (normalized !== item[key]) onChange({ ...item, [key]: normalized });
      } : undefined} />;
    return grid ? <td key={key}>{input}</td> : <div className={key === 'description' ? 'field-wide' : undefined} key={key}>{input}</div>;
  });
}

export function CounterItems({ draft, view, issues, onChange, confirm }: {
  draft: CounterDraft; view: ItemView; issues: Issues; onChange: (draft: CounterDraft) => void; confirm: ConfirmRemoval;
}) {
  function itemControls(item: CounterItem, index: number, grid: boolean) {
    const update = (value: CounterItem) => onChange({ ...draft, items: draft.items.map((entry) => entry.id === item.id ? value : entry) });
    const remove = <button type="button" className="button utility remove" aria-label={`Remove item ${index + 1}`} onClick={() => {
      confirm(itemHasData(item), 'Remove this item?', 'Remove item', () => {
        const items = draft.items.filter((entry) => entry.id !== item.id);
        onChange({ ...draft, items: items.length ? items : [createItem()] });
      });
    }}>{grid ? 'Remove' : 'Remove item'}</button>;
    const fields = <CounterFields item={item} issues={issues} onChange={update} grid={grid} />;
    return grid
      ? <tr key={item.id}>{fields}<td>{remove}</td></tr>
      : <fieldset className="entry-card counter-card" key={item.id}><legend>Item {index + 1}</legend><div className="pair-grid">{fields}</div>{remove}</fieldset>;
  }

  return (
    <>
      {view === 'grid'
        ? <ItemsGrid counter label="Counter items grid" columns={counterFields.map((field) => field.label)}>{draft.items.map((item, index) => itemControls(item, index, true))}</ItemsGrid>
        : <div className="entry-list">{draft.items.map((item, index) => itemControls(item, index, false))}</div>}
      <div className="counter-footer">
        <button type="button" className="button" onClick={() => onChange({ ...draft, items: [...draft.items, createItem()] })}>Add item</button>
        <div className="batch-total"><span>Batch total</span><output>{formatMoney(reviewDraft(draft).amountTotal)}</output></div>
      </div>
    </>
  );
}
