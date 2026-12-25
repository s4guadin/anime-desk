import { createNexus } from '../shared/nexus-core.js';

/**
 * Nexus (nexusmangas.com) — provedor de mangás, lado Node/Express.
 *
 * A lógica (PostgREST do Supabase do Nexus + edge `read-chapter`) mora em
 * `shared/nexus-core.js`, a mesma usada pelo Worker. Aqui só se cria a
 * instância com a configuração de ambiente e se exportam as funções.
 */

const provider = createNexus({
  supabase: process.env.NEXUS_SUPABASE,
  assets: process.env.NEXUS_ASSETS,
  anonKey: process.env.NEXUS_ANON_KEY,
});

export const safeWorkRef = provider.safeWorkRef;
export const safeChapterId = provider.safeChapterId;
export const list = provider.list;
export const work = provider.work;
export const chapter = provider.chapter;
