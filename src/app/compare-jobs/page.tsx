import { ComparisonPage, comparisonMetadata } from '@/components/comparison/ComparisonPage';

export function generateMetadata() {
  return comparisonMetadata('en');
}

export default function Page({ searchParams }: { searchParams?: { via?: string | string[] } }) {
  return <ComparisonPage language="en" via={searchParams?.via} />;
}
