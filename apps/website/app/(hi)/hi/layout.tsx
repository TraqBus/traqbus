import '../../globals.css';
import { metadataFor, Shell } from '../../components/Shell';

export const metadata = metadataFor('hi');
export { viewport } from '../../components/Shell';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <Shell lang="hi">{children}</Shell>;
}
