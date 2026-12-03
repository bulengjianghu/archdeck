/** 来源文档的短名：ADR 写「ADR-0019」，其余写文件名 */
export const docTitle = (path: string) => {
  const f = path.split('/').pop() ?? path
  const adr = /^(\d{4})-/.exec(f)
  return adr && path.includes('/adr/') ? `ADR-${adr[1]}` : f.replace(/\.md$/i, '')
}
