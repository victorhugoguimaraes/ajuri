import { createContext, useContext } from 'react'
import { campaignPage } from './domain/campaigns'
import { exampleProjectPage, exampleProjects, findExampleProject } from './domain/exampleProjects'

const libraryPage = '/campanhas/biblioteca'
const libraryId = 'aurora-biblioteca'
const commentsHash = '#campaign-comments'
const commentsAlias = '#comentarios'
const publishedComments = /^\/campanhas\/ver\?id=[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}#(?:campaign-comments|comentarios)$/

export function commentLoginHref(campaign: string, hash: string) {
  const page = campaign === libraryId ? libraryPage
    : findExampleProject(campaign) ? exampleProjectPage(campaign)
    : campaignPage(campaign)
  const destination = page + (hash === commentsAlias ? commentsAlias : commentsHash)
  return `/entrar?${new URLSearchParams({ voltar: destination })}`
}

export function accountReturnPath(search: string) {
  const [destination, ...duplicates] = new URLSearchParams(search).getAll('voltar')
  if (!destination || duplicates.length) return '/perfil'
  if (destination === libraryPage + commentsHash || destination === libraryPage + commentsAlias) return destination
  if (exampleProjects.some(({ id }) => {
    const page = exampleProjectPage(id)
    return destination === page + commentsHash || destination === page + commentsAlias
  })) return destination
  return publishedComments.exec(destination)?.[0] === destination ? destination : '/perfil'
}

export function routeHashTarget(hash: string) {
  return hash === commentsAlias ? commentsHash.slice(1) : hash.slice(1)
}

export const CommentLoginNavigation = createContext<((href: string) => void) | null>(null)

export function CommentLoginLink({ campaign }: { campaign: string }) {
  const navigate = useContext(CommentLoginNavigation)
  const href = commentLoginHref(campaign, window.location.hash)
  return <a href={href} onClick={event => {
    if (!navigate || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    navigate(href)
  }}>Entre na sua conta</a>
}
