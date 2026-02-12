import rss from '@astrojs/rss';
import { BLOG_STATUS, blogTable, createDB } from '@pkg/db';
import { eq } from 'drizzle-orm';
import { getEnvFromAstroLocals } from '../lib/astro-env';

export const prerender = false;

export async function GET(context) {
	const env = getEnvFromAstroLocals(context.locals);
	if (!env.DB) {
		return new Response('DB not configured', { status: 500 });
	}
	const db = createDB({ DB: env.DB });
	const blogs = await db.query.blogTable.findMany({
		where: eq(blogTable.status, BLOG_STATUS.PUBLISHED),
		with: { translations: true },
		orderBy: (blog, { desc }) => [desc(blog.publishedAt)],
		limit: 20,
	});

	const items = blogs
		.map((blog) => {
			const t = blog.translations.find((x) => x.language === 'en');
			if (!t) return null;
			return {
				title: t.title,
				description: t.excerpt ?? '',
				pubDate: blog.publishedAt ?? blog.createdAt,
				link: `/blog/${blog.slug}`,
			};
		})
		.filter(Boolean);

	return rss({
		title: 'Blog',
		description: 'Latest blog posts',
		site: context.site ?? new URL(context.request.url).origin,
		items,
	});
}
