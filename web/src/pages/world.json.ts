import type { APIRoute } from 'astro';
import { world } from '../lib/world';

export const GET: APIRoute = () => new Response(JSON.stringify(world()), { headers: { 'Content-Type': 'application/json' } });
