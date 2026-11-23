import { Detail, DetailsList } from './fields.tsx';
import { displayDate, formatMoney, formatQuantity, normalizeMoney, reviewDraft, type Draft } from './receipts.ts';

export function ReceiptReview({ draft, locked, onEditDetails, onEditItems }: { draft: Draft; locked: boolean; onEditDetails: () => void; onEditItems: () => void }) {
  const review = reviewDraft(draft);
  const { details } = draft;
  const count = review.units.length;
  return (
    <>
      <h2 id="step-heading" tabIndex={-1}>Review receipt</h2>
      <p className="muted review-subtitle">{draft.type === 'delivery' ? 'Delivery Receipt' : 'Counter Receipt'} · {count} {count === 1 ? 'receipt' : 'receipts'}</p>
      <div className="review-layout">
        <section className="surface" aria-labelledby="review-details">
          <div className="section-header"><h3 id="review-details">Receipt details</h3><button className="button link-button" type="button" disabled={locked} onClick={onEditDetails}>Edit details</button></div>
          <DetailsList>
            <Detail label={draft.type === 'delivery' ? 'Deliver to' : 'To'}>{details.company}</Detail>
            <Detail label="From">{details.from}</Detail>
            <Detail label="Date">{displayDate(details.date)}</Detail>
            <Detail label="Receipt No.">Automatic</Detail>
            <Detail label="Received By">{details.receivedBy.trim() ? details.receivedBy : '—'}</Detail>
          </DetailsList>
        </section>
        <section className="surface" aria-labelledby="review-items">
          <div className="section-header"><h3 id="review-items">Items</h3><button className="button link-button" type="button" disabled={locked} onClick={onEditItems}>Edit items</button></div>
          {review.type === 'delivery' ? review.units.map(({ stock, sizes, quantityTotal }, index) => (
            <section className="review-unit" key={stock.id} aria-labelledby={`review-${stock.id}`}>
              <h4 id={`review-${stock.id}`}>Stock {index + 1} · {stock.stock}</h4>
              <p className="muted">C# {stock.c || '—'} · DR# {stock.dr || '—'}</p>
              <table className="review-table">
                <thead><tr><th scope="col">Size</th><th scope="col">Quantity</th><th scope="col">No. of Sacks</th><th scope="col">No. of Unfinished</th></tr></thead>
                <tbody>{sizes.map((row) => <tr key={row.id}><td>{row.size}</td><td>{row.quantity}</td><td>{row.sacks || '—'}</td><td>{row.unfinished || '—'}</td></tr>)}</tbody>
                <tfoot><tr><th scope="row">Total</th><td>{formatQuantity(quantityTotal)}</td><td colSpan={2}></td></tr></tfoot>
              </table>
            </section>
          )) : (
            <>
              {review.units.map(({ item, accepted, calculated, overridden }, index) => (
                <section className="review-unit" key={item.id} aria-labelledby={`review-${item.id}`}>
                  <h4 id={`review-${item.id}`}>Item {index + 1} · {item.description}</h4>
                  <p className="muted">Size {item.size} · C# {item.c || '—'} · DR# {item.dr || '—'}</p>
                  <table className="review-table">
                    <thead><tr><th scope="col">Quantity</th><th scope="col">Price</th><th scope="col">Amount</th></tr></thead>
                    <tbody><tr><td>{item.quantity}</td><td>{normalizeMoney(item.price)}</td><td>{accepted === undefined ? '—' : formatMoney(accepted)}</td></tr></tbody>
                  </table>
                  {overridden && calculated !== undefined && <p className="override-note">Amount changed from {formatMoney(calculated)}.</p>}
                </section>
              ))}
              <div className="batch-total review-total"><span>Batch total</span><strong>{formatMoney(review.amountTotal)}</strong></div>
            </>
          )}
        </section>
      </div>
      <p className="info-note">Receipt numbers are assigned when you generate the PDF.</p>
    </>
  );
}
