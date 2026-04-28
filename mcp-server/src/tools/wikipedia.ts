export const wikipediaToolDefinition = {
  name: "search_wikipedia",
  description: "Search Wikipedia for a topic and return a structured summary including title, extract, and URL.",
  inputSchema: {
    type: "object" as const,
    properties: {
      query: {
        type: "string",
        description: "The search term, e.g. 'Tata Sons'",
      },
    },
    required: ["query"],
  },
};

export async function searchWikipedia(query: string): Promise<string> {
  const encoded = encodeURIComponent(query.replace(/ /g, "_"));
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Wikipedia API error: ${response.status} ${response.statusText}`);
  }

  const data = await response.json() as {
    title: string;
    extract: string;
    content_urls?: { desktop?: { page?: string } };
  };

  return JSON.stringify({
    title: data.title,
    extract: data.extract,
    url: data.content_urls?.desktop?.page ?? "",
  });
}
