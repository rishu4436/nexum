import { SwapApproval,SwapEmbed,WidgetBuilder } from "@/components/swap-widget";
import { MainnetMarkets } from "@/components/mainnet-markets";
import { mainnetMarketsHost, hostSettings } from "@/lib/host";
import { Workspace } from "@/components/workspace";

export default async function Page({ params, searchParams }: {
  params: Promise<{ route?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ route = [] }, query] = await Promise.all([params, searchParams]);
  const options=Object.fromEntries(Object.entries(query).filter((e):e is [string,string]=>typeof e[1]==="string"));
  const network=mainnetMarketsHost()?"mainnet":"preprod";
  const page=route.join("/");
  if(page==="widgets")return <WidgetBuilder network={network} query={options}/>;
  if(page==="widget/swap")return <SwapEmbed network={network} query={options}/>;
  if(page==="swap-review")return <SwapApproval network={network} query={options}/>;
  if(mainnetMarketsHost()) return <MainnetMarkets demoUrl={hostSettings().demoUrl} section={route[0]} orderId={typeof query.order==="string"?query.order:undefined} initialPool={typeof query.pool==="string"?query.pool:undefined}/>;
  return <Workspace route={route} query={options} />;
}
