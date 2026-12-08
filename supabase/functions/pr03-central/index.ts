import edge from "../../../cloud/edge.cjs";

Deno.serve(edge.createEdge({ getEnv: (name: string) => Deno.env.get(name) }));
