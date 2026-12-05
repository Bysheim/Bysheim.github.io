export default function LoadingScreen() {
  return (
    <main role="status" aria-label="Lastar" style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#f2f4ef" }}>
      <span aria-hidden="true" style={{ width: 34, height: 34, boxSizing: "border-box", border: "3px solid #cbd9cf", borderTopColor: "#155b4c", borderRadius: "50%", animation: "hoveleg-spin .75s linear infinite" }} />
      <style>{"@keyframes hoveleg-spin { to { transform: rotate(360deg); } }"}</style>
    </main>
  );
}
