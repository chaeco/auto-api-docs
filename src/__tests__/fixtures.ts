/**
 * Shared test fixtures — RouteInfo[] shaped like what auto-router writes to
 * app.$routes.all.
 */

import { z } from 'zod'
import type { ApiRouteInfo } from '../types.js'

/** Shared paths with multiple methods, mixed auth, and basic meta. */
export const basicRoutes: ApiRouteInfo[] = [
  {
    method: 'GET',
    path: '/api/users',
    requiresAuth: false,
    meta: { tags: ['Users'], description: 'List all users' },
  },
  {
    method: 'POST',
    path: '/api/users',
    requiresAuth: true,
    meta: { tags: ['Users'], summary: 'Create a user' },
  },
  {
    method: 'GET',
    path: '/api/users/:userId',
    requiresAuth: true,
    meta: { tags: ['Users'], operationId: 'getUserById' },
  },
  {
    method: 'DELETE',
    path: '/api/users/:userId',
    requiresAuth: true,
    meta: { tags: ['Users'], deprecated: true },
  },
]

/** Routes with full schema meta (plain JSON Schema). */
export const richRoutes: ApiRouteInfo[] = [
  {
    method: 'POST',
    path: '/api/login',
    requiresAuth: false,
    meta: {
      tags: ['Auth'],
      summary: 'User login',
      description: 'Authenticates a user and returns a token.',
      requestBody: {
        schema: {
          type: 'object',
          required: ['username', 'password'],
          properties: {
            username: { type: 'string' },
            password: { type: 'string' },
          },
        },
        description: 'Credentials',
      },
      queryParams: {
        remember: { type: 'boolean', required: false, description: 'Keep session alive' },
      },
      responses: {
        '200': { description: 'Login succeeded', schema: { type: 'object', properties: { token: { type: 'string' } } } },
        '401': { description: 'Invalid credentials' },
      },
    },
  },
  {
    method: 'GET',
    path: '/api/users/:userId/posts',
    requiresAuth: false,
    meta: {
      tags: ['Posts'],
      pathParams: {
        userId: { type: 'integer', description: 'The user ID' },
      },
    },
  },
]

/** Routes with zod schemas. */
export const zodRoutes: ApiRouteInfo[] = [
  {
    method: 'POST',
    path: '/api/signup',
    requiresAuth: false,
    meta: {
      tags: ['Auth'],
      summary: 'Create an account',
      requestBody: z.object({
        email: z.string().email(),
        password: z.string().min(8),
        age: z.number().int().positive().optional(),
      }),
      responses: {
        '201': {
          description: 'Account created',
          schema: z.object({ id: z.string().uuid() }),
        },
      },
    },
  },
]

/** Edge cases: untagged, no meta, multi-param, OPTIONS/HEAD, all-protected. */
export const edgeRoutes: ApiRouteInfo[] = [
  { method: 'GET', path: '/api/health', requiresAuth: false },
  {
    method: 'GET',
    path: '/api/users/:userId/posts/:postId',
    requiresAuth: false,
    meta: { pathParams: { postId: { type: 'integer' } } },
  },
  { method: 'OPTIONS', path: '/api/users', requiresAuth: false },
  { method: 'HEAD', path: '/api/health', requiresAuth: false },
]

/** All routes protected — asserts securitySchemes presence. */
export const protectedRoutes: ApiRouteInfo[] = [
  { method: 'GET', path: '/api/admin', requiresAuth: true, meta: { tags: ['Admin'] } },
  { method: 'POST', path: '/api/admin', requiresAuth: true, meta: { tags: ['Admin'] } },
]

/** All routes public — asserts securitySchemes absence. */
export const publicRoutes: ApiRouteInfo[] = [
  { method: 'GET', path: '/api/health', requiresAuth: false },
]

/** A mock app carrying a route registry, mirroring auto-router's app.$routes. */
export function createMockApp(routes: ApiRouteInfo[]): {
  app: { $routes: { publicRoutes: unknown[]; protectedRoutes: unknown[]; all: ApiRouteInfo[] } }
} {
  const protectedCount = routes.filter(r => r.requiresAuth).length
  return {
    app: {
      $routes: {
        publicRoutes: routes.filter(r => !r.requiresAuth),
        protectedRoutes: routes.filter(r => r.requiresAuth),
        all: routes,
      },
    },
  }
}
