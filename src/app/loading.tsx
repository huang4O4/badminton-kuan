export default function Loading() {
  return (
    <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center", color: "#0f7a3d" }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 48 }}>🏸</div>
        <p className="mut">กำลังโหลด…</p>
      </div>
    </div>
  );
}
