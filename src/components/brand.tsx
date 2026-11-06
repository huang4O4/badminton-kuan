/** Single source for the gang logo. Swap the file in /public and change LOGO_SRC here. */
export const LOGO_SRC = "/logo.jpg";
export const LOGO_ALT = "ก๊วนจอนนี่ Jonny's Gang Badminton Club";

export function BrandLogo({ size = 230 }: { size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={LOGO_SRC} alt={LOGO_ALT} width={size} height={size} style={{ width: size, height: size, objectFit: "cover", borderRadius: "50%", border: "2px solid #d1d5db", boxShadow: "0 2px 8px rgba(0,0,0,.08)", background: "#fff", margin: "0 auto", display: "block" }} />
  );
}
