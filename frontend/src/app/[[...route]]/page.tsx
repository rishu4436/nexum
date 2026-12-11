import { Workspace } from "@/components/workspace";

export default async function Page({ params, searchParams }: {
  params: Promise<{ route?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ route = [] }, query] = await Promise.all([params, searchParams]);
  return <Workspace route={route} query={Object.fromEntries(Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === "string"))} />;
}
