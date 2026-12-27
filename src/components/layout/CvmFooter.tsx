/**
 * Permanent, discreet CVM Res. 19/2020 and 20/2021 educational disclaimer.
 * Deliberately avoids any wording that could read as analysis or advice.
 */
export function CvmFooter() {
  return (
    <footer
      data-testid="cvm-footer"
      className="border-t border-border bg-surface px-4 py-4 text-center text-[11px] leading-relaxed text-muted-foreground"
    >
      <p className="mx-auto max-w-3xl">
        AporteLab é uma ferramenta open-source (MIT) de controle patrimonial
        pessoal e caráter educacional. Não constitui oferta, análise ou
        consultoria de valores mobiliários, nos termos das Resoluções CVM nº
        19/2020 e nº 20/2021.
      </p>
      <p className="mx-auto mt-1 max-w-3xl">
        Seus dados são processados localmente no navegador. Confirme sempre as
        informações nos canais oficiais da B3, CVM e Banco Central do Brasil.
      </p>
    </footer>
  );
}
