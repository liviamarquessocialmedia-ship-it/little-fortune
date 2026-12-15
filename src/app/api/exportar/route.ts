import { exigirSessao, respostaDeErro } from "@/lib/supabase/servidor";
import { exportar } from "@/lib/servidor/backup";

// Backup completo em JSON, baixado direto no aparelho dela (o plano gratuito do Supabase não faz backup automático).
export async function GET() {
  try {
    const { sb } = await exigirSessao();
    const b = await exportar(sb);
    const dia = new Date().toISOString().slice(0, 10);
    return new Response(JSON.stringify(b), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="little-fortune-backup-${dia}.json"`, "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    return respostaDeErro(e);
  }
}
