import { describe, expect, test } from 'bun:test'
import { accountReturnPath, commentLoginHref, routeHashTarget } from './navigation'

const campaignId = '2d30dfcb-d914-4cf6-9d3b-0f06a2286007'
const library = '/campanhas/biblioteca'
const published = `/campanhas/ver?id=${campaignId}`
const searchFor = (destination: string) => `?${new URLSearchParams({ voltar: destination })}`

describe('retorno à conversa após autenticação', () => {
  test.each([
    ['aurora-biblioteca', '#comentarios', `${library}#comentarios`],
    ['aurora-biblioteca', '#transparencia', `${library}#campaign-comments`],
    ['agua', '#comentarios', '/campanhas/agua#comentarios'],
    ['energia', '', '/campanhas/energia#campaign-comments'],
    [campaignId, '', `${published}#campaign-comments`],
    [campaignId, '#comentarios', `${published}#comentarios`],
  ])('conserva o destino dos comentários de %s com hash %s', (campaign, hash, destination) => {
    const href = commentLoginHref(campaign, hash)
    expect(href).toBe(`/entrar${searchFor(destination)}`)
    expect(accountReturnPath(href.slice('/entrar'.length))).toBe(destination)
  })

  test.each([
    '',
    'https://example.com/campanhas/biblioteca#comentarios',
    '//example.com/campanhas/biblioteca#comentarios',
    '/\\example.com/campanhas/biblioteca#comentarios',
    'javascript:void(0)',
    '/gestao/financas',
    '/entrar',
    '/outra/../campanhas/biblioteca#comentarios',
    '/campanhas/%62iblioteca#comentarios',
    `${library}?id=${campaignId}#comentarios`,
    `${library}#cofre`,
    '/campanhas/agua?extra=1#comentarios',
    '/campanhas/inexistente#comentarios',
    `${published}&aprovar=1#comentarios`,
    `${published}&id=${campaignId}#comentarios`,
    `${published}#comentarios\n`,
    '/campanhas/ver?id=invalido#comentarios',
  ])('usa o perfil para destino fora da lista permitida: %j', destination => {
    expect(accountReturnPath(searchFor(destination))).toBe('/perfil')
  })

  test('usa o perfil sem parâmetro ou com parâmetro duplicado', () => {
    expect(accountReturnPath('')).toBe('/perfil')
    const search = searchFor(`${library}#comentarios`)
    expect(accountReturnPath(`${search}&${search.slice(1)}`)).toBe('/perfil')
  })

  test('resolve os dois hashes de comentários para o mesmo elemento', () => {
    expect(routeHashTarget('#comentarios')).toBe('campaign-comments')
    expect(routeHashTarget('#campaign-comments')).toBe('campaign-comments')
    expect(routeHashTarget('#transparencia')).toBe('transparencia')
  })
})
