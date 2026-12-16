export default function UpiQr({ upiId, storeName, amount, size = 148, note = '' }) {
  const cleanId = (upiId || '').trim();
  const amt = Number(amount || 0);
  if (!cleanId || amt <= 0) return null;

  const params = new URLSearchParams({
    pa: cleanId,
    pn: (storeName || 'Store').trim(),
    am: amt.toFixed(2),
    cu: 'INR',
  });
  if (note) params.set('tn', note);

  const upiUri = `upi://pay?${params.toString()}`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=4&data=${encodeURIComponent(upiUri)}`;

  return (
    <div style={{ textAlign: 'center', padding: '10px 8px', background: '#fff', color: '#111', border: '1px dashed var(--line)', borderRadius: 10 }}>
      <div className="tiny" style={{ fontWeight: 700, marginBottom: 6 }}>
        Scan &amp; Pay via UPI (GPay / PhonePe / Paytm)
      </div>
      <img
        src={qrUrl}
        alt={`UPI QR for ₹${amt.toFixed(2)}`}
        width={size}
        height={size}
        style={{ display: 'block', margin: '0 auto', borderRadius: 6 }}
      />
      <div className="tiny mono" style={{ marginTop: 6, fontWeight: 700 }}>
        ₹ {amt.toFixed(2)} • {cleanId}
      </div>
    </div>
  );
}
