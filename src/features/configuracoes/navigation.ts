const tabs = ['usuarios', 'convites', 'perfis', 'historico', 'meu-acesso'] as const;
export type AccessTab = typeof tabs[number];

export function isAccessTab(value: string | null): value is AccessTab {
  return tabs.some(tab => tab === value);
}

export function accessUrl(tab?: AccessTab, adding = false) {
  const params = new URLSearchParams({secao: 'configuracoes', grupo: 'acessos'});
  if (tab) params.set('aba', tab);
  if (tab === 'convites' && adding) params.set('adicionar', '1');
  return '?' + params.toString();
}
