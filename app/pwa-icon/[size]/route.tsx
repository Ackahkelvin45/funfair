import { ImageResponse } from 'next/og';

// App icon PNGs for the manifest / home screen: navy square with the gold ticket icon.
export async function GET(_: Request, { params }: { params: Promise<{ size: string }> }) {
  const size = Math.min(1024, Math.max(16, Number((await params).size) || 192));
  const icon = Math.round(size * 0.55);
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#13206b' }}>
        <svg width={icon} height={icon} viewBox="0 0 24 24" fill="none" stroke="#d9ad48" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2zM13 5v2M13 17v2M13 11v2" />
        </svg>
      </div>
    ),
    { width: size, height: size, headers: { 'Cache-Control': 'public, max-age=604800' } },
  );
}
