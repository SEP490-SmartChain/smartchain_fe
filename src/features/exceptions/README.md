# Exceptions Feature (`src/features/exceptions`)

Feature slice cho màn hình **“Việc cần xử lý”** (`/exceptions`), gộp hàng đợi sự cố vận hành (`OPERATIONS`) và cảnh báo giao hàng SLA (`SLA`) vào một danh sách thống nhất.

## Ranh giới phụ thuộc

- Chỉ đọc projection hợp nhất từ `GET /v1/operations/exception-worklist` qua `exceptionWorklistApi`.
- Tái sử dụng điều tra sự cố vận hành (`ExceptionInvestigation`), sửa địa chỉ giao hàng (`ExceptionAddressCorrection`) và `pendingExceptionCommand` qua public API `@/features/orders`.
- Tái sử dụng lệnh `slaExceptionCommands` (`assign`, `retryLabel`), helper `computeOverdueElapsed` và `mapFulfillmentStatusToStageKey` qua public API `@/features/shipments`.
- Không import nội bộ sang `orders` hoặc `shipments`.
