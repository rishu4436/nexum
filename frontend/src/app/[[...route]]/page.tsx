import { MainnetMarkets } from "@/components/mainnet-markets";
import { mainnetMarketsHost, hostSettings } from "@/lib/host";
import { Workspace } from "@/components/workspace";

export default async function Page({ params, searchParams }: {
  params: Promise<{ route?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ route = [] }, query] = await Promise.all([params, searchParams]);
  if(mainnetMarketsHost()) return <MainnetMarkets demoUrl={hostSettings().demoUrl} section={route[0]} orderId={typeof query.order==="string"?query.order:undefined} initialPool={typeof query.pool==="string"?query.pool:undefined}/>;
  return <Workspace route={route} query={Object.fromEntries(Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === "string"))} />;
}
