import { AbsoluteFill, Easing, Sequence, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { COUNTER_SAMPLE, DELIVERY_SAMPLE, STORY_SCENES } from './story-data.ts';

const SMOOTH_OUT = Easing.bezier(0.22, 1, 0.36, 1);

function SceneBadge({ badge, receiptRef }: { badge: string; receiptRef: string }) {
  const frame = useCurrentFrame();
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 24,
        opacity: interpolate(frame, [0, 14], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: SMOOTH_OUT }),
      }}
    >
      <span
        style={{
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: 18,
          color: '#c9c0d8',
          letterSpacing: '0.02em',
        }}
      >
        {badge}
      </span>
      <span
        style={{
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: 17,
          fontWeight: 700,
          color: '#fffdfa',
          background: 'rgba(255, 253, 250, 0.12)',
          border: '1px solid rgba(255, 253, 250, 0.16)',
          padding: '6px 14px',
          borderRadius: 999,
        }}
      >
        {receiptRef}
      </span>
    </div>
  );
}

function SceneImport() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill
      style={{
        padding: 44,
        background: '#1a1328',
        color: '#fffdfa',
        fontFamily: '"DM Sans", system-ui, sans-serif',
        justifyContent: 'space-between',
      }}
    >
      <SceneBadge badge={STORY_SCENES[0].badge} receiptRef={STORY_SCENES[0].receiptRef} />

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '0.92fr 1.25fr',
          gap: 24,
          alignItems: 'stretch',
          flex: 1,
        }}
      >
        {/* Incoming raw file card */}
        <div
          style={{
            background: '#241b38',
            border: '1px solid rgba(255, 253, 250, 0.14)',
            borderRadius: 18,
            padding: 24,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            opacity: interpolate(frame, [0, 18], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: SMOOTH_OUT }),
            translate: interpolate(frame, [0, 22], ['-18px 0px', '0px 0px'], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
              easing: SMOOTH_OUT,
            }),
          }}
        >
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#c6b5f5' }}>
              Source batch
            </div>
            <div style={{ fontSize: 24, fontWeight: 800, marginTop: 8, letterSpacing: '-0.03em' }}>
              Batch_Nov28.xlsx
            </div>
            <div style={{ fontSize: 15, color: '#c9c0d8', marginTop: 8, lineHeight: 1.45 }}>
              Spreadsheet, document, PDF, or direct manual entry
            </div>
          </div>

          <div style={{ display: 'grid', gap: 10, marginTop: 18 }}>
            {['ST-204 · S · 36 pcs', 'ST-204 · M · 64 pcs', 'ST-204 · L · 48 pcs'].map((line, index) => (
              <div
                key={line}
                style={{
                  background: 'rgba(255, 253, 250, 0.07)',
                  borderRadius: 10,
                  padding: '10px 14px',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: 15,
                  color: '#ebe4f5',
                  opacity: interpolate(frame, [10 + index * 8, 24 + index * 8], [0, 1], {
                    extrapolateLeft: 'clamp',
                    extrapolateRight: 'clamp',
                    easing: SMOOTH_OUT,
                  }),
                }}
              >
                {line}
              </div>
            ))}
          </div>
        </div>

        {/* Organized paper receipt card */}
        <div
          style={{
            background: '#fffdfa',
            color: '#201a2c',
            borderRadius: 18,
            padding: 26,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            boxShadow: '0 24px 48px rgba(8, 4, 18, 0.42)',
            opacity: interpolate(frame, [14, 34], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: SMOOTH_OUT }),
            translate: interpolate(frame, [14, 36], ['24px 0px', '0px 0px'], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
              easing: SMOOTH_OUT,
            }),
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e6dfee', paddingBottom: 14 }}>
            <div>
              <div style={{ fontSize: 19, fontWeight: 800, letterSpacing: '-0.02em' }}>DELIVERY RECEIPT</div>
              <div style={{ fontSize: 14, color: '#665f70', marginTop: 2 }}>To: {DELIVERY_SAMPLE.deliveredTo}</div>
            </div>
            <span style={{ background: '#f1ebfc', color: '#4e30a4', padding: '5px 12px', borderRadius: 8, fontWeight: 800, fontFamily: 'ui-monospace, monospace', fontSize: 16 }}>
              {DELIVERY_SAMPLE.receiptNo}
            </span>
          </div>

          <div style={{ display: 'grid', gap: 9, marginTop: 14 }}>
            {DELIVERY_SAMPLE.rows.map((row, idx) => (
              <div
                key={`${row.stock}-${row.size}`}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1.1fr 0.6fr 0.8fr 0.9fr',
                  alignItems: 'center',
                  padding: '9px 12px',
                  borderRadius: 10,
                  background: idx % 2 === 0 ? '#f7f5f9' : '#fffdfa',
                  border: '1px solid #eae4f0',
                  fontSize: 15,
                  opacity: interpolate(frame, [Math.round(0.9 * fps) + idx * 8, Math.round(1.3 * fps) + idx * 8], [0, 1], {
                    extrapolateLeft: 'clamp',
                    extrapolateRight: 'clamp',
                    easing: SMOOTH_OUT,
                  }),
                  translate: interpolate(frame, [Math.round(0.9 * fps) + idx * 8, Math.round(1.3 * fps) + idx * 8], ['0px 10px', '0px 0px'], {
                    extrapolateLeft: 'clamp',
                    extrapolateRight: 'clamp',
                    easing: SMOOTH_OUT,
                  }),
                }}
              >
                <strong style={{ fontWeight: 700 }}>{row.stock}</strong>
                <span style={{ color: '#5b5368' }}>{row.size}</span>
                <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{row.quantity} pcs</span>
                <span style={{ textAlign: 'right', color: '#4e30a4', fontWeight: 700 }}>{row.sacks} sacks</span>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 12, marginTop: 10, borderTop: '1px solid #e6dfee', fontSize: 15, fontWeight: 700 }}>
            <span style={{ color: '#665f70' }}>Grouped by stock &amp; size</span>
            <span style={{ color: '#4e30a4' }}>{DELIVERY_SAMPLE.totalQuantity} pcs · {DELIVERY_SAMPLE.totalSacks} sacks</span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

function SceneTotals() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const totalProgress = interpolate(frame, [Math.round(1.6 * fps), Math.round(2.6 * fps)], [0, 28350], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: SMOOTH_OUT,
  });

  const formattedTotal = `₱${Math.round(totalProgress).toLocaleString('en-US')}.00`;

  return (
    <AbsoluteFill
      style={{
        padding: 44,
        background: '#1a1328',
        color: '#fffdfa',
        fontFamily: '"DM Sans", system-ui, sans-serif',
        justifyContent: 'space-between',
      }}
    >
      <SceneBadge badge={STORY_SCENES[1].badge} receiptRef={STORY_SCENES[1].receiptRef} />

      <div
        style={{
          background: '#fffdfa',
          color: '#201a2c',
          borderRadius: 20,
          padding: 30,
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          boxShadow: '0 24px 48px rgba(8, 4, 18, 0.44)',
          opacity: interpolate(frame, [0, 16], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: SMOOTH_OUT }),
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', borderBottom: '1px solid #e5dfec', paddingBottom: 16 }}>
          <div>
            <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-0.03em' }}>COUNTER RECEIPT</div>
            <div style={{ fontSize: 15, color: '#665f70', marginTop: 3 }}>
              To: {COUNTER_SAMPLE.to} · {COUNTER_SAMPLE.date}
            </div>
          </div>
          <span style={{ background: '#f1ebfc', color: '#4e30a4', padding: '6px 14px', borderRadius: 8, fontFamily: 'ui-monospace, monospace', fontWeight: 800, fontSize: 17 }}>
            {COUNTER_SAMPLE.receiptNo}
          </span>
        </div>

        <div style={{ display: 'grid', gap: 10, marginBlock: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.8fr 0.6fr 0.7fr 1fr 1.1fr', fontSize: 13, fontWeight: 700, color: '#665f70', letterSpacing: '0.06em', paddingInline: 14 }}>
            <span>DESCRIPTION</span>
            <span>SIZE</span>
            <span style={{ textAlign: 'right' }}>QTY</span>
            <span style={{ textAlign: 'right' }}>PRICE</span>
            <span style={{ textAlign: 'right' }}>AMOUNT</span>
          </div>
          {COUNTER_SAMPLE.rows.map((row, idx) => (
            <div
              key={row.description}
              style={{
                display: 'grid',
                gridTemplateColumns: '1.8fr 0.6fr 0.7fr 1fr 1.1fr',
                alignItems: 'center',
                padding: '13px 14px',
                borderRadius: 12,
                background: '#f7f5f9',
                border: '1px solid #e7e1ee',
                fontSize: 17,
                opacity: interpolate(frame, [14 + idx * 12, 28 + idx * 12], [0, 1], {
                  extrapolateLeft: 'clamp',
                  extrapolateRight: 'clamp',
                  easing: SMOOTH_OUT,
                }),
                translate: interpolate(frame, [14 + idx * 12, 28 + idx * 12], ['0px 12px', '0px 0px'], {
                  extrapolateLeft: 'clamp',
                  extrapolateRight: 'clamp',
                  easing: SMOOTH_OUT,
                }),
              }}
            >
              <strong style={{ fontWeight: 700 }}>{row.description}</strong>
              <span style={{ color: '#5b5368' }}>{row.size}</span>
              <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{row.quantity}</span>
              <span style={{ textAlign: 'right', color: '#5b5368', fontVariantNumeric: 'tabular-nums' }}>₱{row.price}</span>
              <strong style={{ textAlign: 'right', color: '#201a2c', fontVariantNumeric: 'tabular-nums' }}>₱{row.amount}</strong>
            </div>
          ))}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#f1ebfc',
            border: '1px solid #d9cbf6',
            borderRadius: 14,
            padding: '16px 20px',
            opacity: interpolate(frame, [Math.round(1.5 * fps), Math.round(2.0 * fps)], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
              easing: SMOOTH_OUT,
            }),
          }}
        >
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#4e30a4' }}>
              Calculated automatically
            </div>
            <div style={{ fontSize: 15, color: '#4b3f63', marginTop: 2 }}>
              Longer receipts spill neatly onto continuation sheets
            </div>
          </div>
          <div style={{ fontSize: 30, fontWeight: 800, color: '#3c237f', fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.03em' }}>
            {formattedTotal}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

function ScenePrintAndSiloed() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill
      style={{
        padding: 44,
        background: '#1a1328',
        color: '#fffdfa',
        fontFamily: '"DM Sans", system-ui, sans-serif',
        justifyContent: 'space-between',
      }}
    >
      <SceneBadge badge={STORY_SCENES[2].badge} receiptRef={STORY_SCENES[2].receiptRef} />

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1.1fr 0.24fr 0.96fr',
          gap: 16,
          alignItems: 'center',
          flex: 1,
        }}
      >
        {/* 2-up A4 print sheet */}
        <div
          style={{
            background: '#fffdfa',
            color: '#201a2c',
            borderRadius: 18,
            padding: 24,
            boxShadow: '0 24px 48px rgba(8, 4, 18, 0.42)',
            opacity: interpolate(frame, [0, 18], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: SMOOTH_OUT }),
            translate: interpolate(frame, [0, 20], ['-20px 0px', '0px 0px'], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
              easing: SMOOTH_OUT,
            }),
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 16 }}>DELIVERY RECEIPT</strong>
            <span style={{ fontFamily: 'ui-monospace, monospace', fontWeight: 800, color: '#4e30a4', background: '#f1ebfc', padding: '3px 10px', borderRadius: 6, fontSize: 14 }}>
              {DELIVERY_SAMPLE.receiptNo}
            </span>
          </div>
          <div style={{ marginTop: 10, fontSize: 14, color: '#5b5368' }}>
            176 pcs · 6 sacks · Saved in History
          </div>

          <div
            style={{
              marginBlock: 18,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              color: '#9b91ac',
              fontSize: 11,
              fontFamily: 'ui-monospace, monospace',
              letterSpacing: '0.16em',
            }}
          >
            <div style={{ flex: 1, borderTop: '1.5px dashed #b9aec8' }} />
            <span>CUT HERE</span>
            <div style={{ flex: 1, borderTop: '1.5px dashed #b9aec8' }} />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 16 }}>DELIVERY RECEIPT</strong>
            <span style={{ fontFamily: 'ui-monospace, monospace', fontWeight: 800, color: '#4e30a4', background: '#f1ebfc', padding: '3px 10px', borderRadius: 6, fontSize: 14 }}>
              {DELIVERY_SAMPLE.secondReceiptNo}
            </span>
          </div>
          <div style={{ marginTop: 10, fontSize: 14, color: '#5b5368' }}>
            Two numbered receipts per A4 sheet
          </div>
        </div>

        {/* Handoff connector arrow */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 8,
            opacity: interpolate(frame, [Math.round(0.8 * fps), Math.round(1.3 * fps)], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
              easing: SMOOTH_OUT,
            }),
            translate: interpolate(frame, [Math.round(0.8 * fps), Math.round(1.3 * fps)], ['-10px 0px', '0px 0px'], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
              easing: SMOOTH_OUT,
            }),
          }}
        >
          <div style={{ fontSize: 28, color: '#c6b5f5', fontWeight: 700 }}>→</div>
          <div style={{ fontSize: 11, fontFamily: 'ui-monospace, monospace', color: '#c9c0d8', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            1 tap
          </div>
        </div>

        {/* Companion Siloed mobile handoff card */}
        <div
          style={{
            background: '#241b38',
            border: '1px solid rgba(198, 181, 245, 0.34)',
            borderRadius: 22,
            padding: 24,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            opacity: interpolate(frame, [Math.round(1.1 * fps), Math.round(1.7 * fps)], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
              easing: SMOOTH_OUT,
            }),
            translate: interpolate(frame, [Math.round(1.1 * fps), Math.round(1.7 * fps)], ['20px 0px', '0px 0px'], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
              easing: SMOOTH_OUT,
            }),
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#c6b5f5' }}>
              Companion App
            </span>
            <span style={{ fontSize: 12, padding: '3px 10px', borderRadius: 999, background: 'rgba(198, 181, 245, 0.16)', color: '#efe8ff', fontWeight: 700 }}>
              Received
            </span>
          </div>
          <div style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.03em' }}>Siloed</div>
          <div style={{ display: 'grid', gap: 8, background: 'rgba(255, 253, 250, 0.06)', borderRadius: 12, padding: 14, fontSize: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#c9c0d8' }}>Receipt PDF</span>
              <strong style={{ color: '#fffdfa' }}>Attached</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#c9c0d8' }}>Date</span>
              <strong style={{ color: '#fffdfa' }}>{COUNTER_SAMPLE.date}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#c9c0d8' }}>Total carried</span>
              <strong style={{ color: '#c6b5f5' }}>{COUNTER_SAMPLE.totalAmount}</strong>
            </div>
          </div>
          <div style={{ fontSize: 13, color: '#c9c0d8' }}>
            Direct mobile sharing on Android phones
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

export function WorkflowReel() {
  return (
    <AbsoluteFill style={{ backgroundColor: '#1a1328' }}>
      <Sequence from={STORY_SCENES[0].startFrame} durationInFrames={STORY_SCENES[0].durationFrames}>
        <SceneImport />
      </Sequence>
      <Sequence from={STORY_SCENES[1].startFrame} durationInFrames={STORY_SCENES[1].durationFrames}>
        <SceneTotals />
      </Sequence>
      <Sequence from={STORY_SCENES[2].startFrame} durationInFrames={STORY_SCENES[2].durationFrames}>
        <ScenePrintAndSiloed />
      </Sequence>
    </AbsoluteFill>
  );
}
