import { ComparisonPage, comparisonMetadata } from '@/components/comparison/ComparisonPage';

export function generateMetadata() {
  return comparisonMetadata('es');
}

export default async function Page(props: { searchParams?: Promise<{ via?: string | string[] }> }) {
  const searchParams = await props.searchParams;
  return <ComparisonPage language="es" via={searchParams?.via} />;
}
