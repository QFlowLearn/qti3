import { runBoth } from "./session.mjs";

const input = await new Response(Deno.stdin.readable).json();
console.log(JSON.stringify(runBoth(input)));
