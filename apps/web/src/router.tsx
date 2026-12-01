import { createBrowserRouter } from 'react-router';
import { Layout } from './components/Layout';
import { NotFoundPage } from './components/NotFoundPage';
import { PlaceholderPage } from './components/PlaceholderPage';
import { navItems } from './lib/navigation';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <Layout />,
    children: [
      ...navItems.map((item) =>
        item.path === '/'
          ? { index: true, element: <PlaceholderPage item={item} /> }
          : { path: item.path.slice(1), element: <PlaceholderPage item={item} /> },
      ),
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
