/** Single source for the gang logo. Swap the file in /public and change LOGO_SRC here. */
export const LOGO_SRC = "/logo.jpg";
export const LOGO_ALT = "ก๊วนจอนนี่ Jonny's Gang Badminton Club";

export function BrandLogo({ size = 230 }: { size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={LOGO_SRC} alt={LOGO_ALT} width={size} height={size} style={{ width: size, height: size, objectFit: "cover", borderRadius: "50%", border: "3px solid #111", boxShadow: "6px 6px 0 #c9a227", background: "#fff", margin: "0 auto", display: "block" }} />
  );
}
