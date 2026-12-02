import { Can } from '@/components/Common/Can/Can';
import { ExceptionWorklist } from '@/features/exceptions';

/**
 * Unified exception worklist ("Việc cần xử lý") combining operational exceptions
 * and carrier SLA alerts into a single priority-sorted work queue at `/exceptions`.
 */
export default function ExceptionsPage() {
  return (
    <Can capability="exceptions.view">
      <ExceptionWorklist />
    </Can>
  );
}
