/**
 * Optional type augmentation for @chaeco/auto-router's RouteMeta.
 *
 * This lets routes written with auto-router's `createHandler(handler, meta)` see
 * the schema-declaration fields below as typed properties. Adding narrower props
 * under RouteMeta's `[key: string]: unknown` index signature is valid TypeScript,
 * and the augmentation is inert when auto-router is not installed.
 */

import type { RouteMeta as BaseRouteMeta } from '@chaeco/auto-router'

declare module '@chaeco/auto-router' {
  interface RouteMeta {
    summary?: string
    tags?: string[]
    operationId?: string
    deprecated?: boolean
    /** Documented protection state. auto-router 0.4+ no longer classifies routes, so declare it here for lock markers. */
    requiresAuth?: boolean
    requestBody?: unknown
    queryParams?: unknown
    pathParams?: unknown
    headerParams?: unknown
    cookieParams?: unknown
    security?: unknown
    servers?: unknown
    callbacks?: unknown
    responses?: unknown
  }
}

export type RouteMeta = BaseRouteMeta
