export function Logo({ className }: { className?: string }) {
  // A imagem original vem cortada em cima e embaixo; o SVG completa o círculo.
  return (
    <svg viewBox="38 -74.5 560 560" role="img" aria-label="Barbearia Alcapone" className={className}>
      <defs><clipPath id="disco"><circle cx="318" cy="205.5" r="279" /></clipPath></defs>
      <circle cx="318" cy="205.5" r="280" />
      <circle cx="318" cy="205.5" r="242" fill="#fff" />
      <circle cx="318" cy="205.5" r="222.5" fill="none" stroke="#101010" strokeWidth="9" />
      <ellipse cx="449" cy="2" rx="60" ry="17" fill="#fff" />
      <ellipse cx="448" cy="2" rx="47" ry="9" fill="#101010" />
      <image clipPath="url(#disco)" width="640" height="411" href={import.meta.env.BASE_URL + "logo.jpg"} />
    </svg>
  );
}
