import { ComparisonPage, comparisonMetadata } from '@/components/comparison/ComparisonPage';

export function generateMetadata() {
  return comparisonMetadata('es');
}

export default function Page({ searchParams }: { searchParams?: { via?: string | string[] } }) {
  return <ComparisonPage language="es" via={searchParams?.via} />;
}
