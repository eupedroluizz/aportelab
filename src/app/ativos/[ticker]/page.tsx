import { AssetDetailPage } from '@/components/portfolio/AssetDetailPage';

export interface AssetDetailRouteProps {
  params: Promise<{ ticker: string }>;
}

export default async function AssetDetailRoute({
  params,
}: AssetDetailRouteProps) {
  const { ticker } = await params;
  let decoded = ticker;
  try {
    decoded = decodeURIComponent(ticker);
  } catch {
    decoded = ticker;
  }
  const normalized = decoded.trim().toUpperCase();
  return <AssetDetailPage ticker={normalized} />;
}
