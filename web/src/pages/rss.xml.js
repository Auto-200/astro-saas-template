import rss from '@astrojs/rss';
import { fetchApiJson } from '../lib/internal-api';

export const prerender = false;

export async function GET(context) {
	const payload = await fetchApiJson(context.request, '/api/blog/posts?locale=en&limit=20');
	if (!payload || !Array.isArray(payload.posts)) {
		return new Response('Failed to load blog posts', { status: 500 });
	}
	const posts = payload.posts;

	const items = posts
		.map((post) => ({
			title: post.title,
			description: post.excerpt ?? '',
			pubDate: post.publishedAt ? new Date(post.publishedAt) : new Date(),
			link: `/blog/${post.slug}`,
		}))
		.filter(Boolean);

	return rss({
		title: 'Blog',
		description: 'Latest blog posts',
		site: context.site ?? new URL(context.request.url).origin,
		items,
	});
}
