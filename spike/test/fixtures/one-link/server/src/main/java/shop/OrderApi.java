package shop;

@RestController
@RequestMapping("/api/orders")
class OrderApi {

	@GetMapping
	List<String> all() {
		return List.of();
	}

	@PostMapping("/{id}/pay")
	ResponseEntity<?> pay() {
		return ResponseEntity.ok().build();
	}

	@PostMapping("/{id}/refund")
	ResponseEntity<?> refund() {
		return ResponseEntity.ok().build();
	}
}
