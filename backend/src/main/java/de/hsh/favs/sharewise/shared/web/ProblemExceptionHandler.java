package de.hsh.favs.sharewise.shared.web;

import de.hsh.favs.sharewise.shared.DomainException;
import de.hsh.favs.sharewise.shared.ErrorCode;
import jakarta.validation.ConstraintViolationException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/**
 * Maps exceptions to RFC 7807 problem+json with the stable "code" property of the API
 * contract.
 */
@RestControllerAdvice
public class ProblemExceptionHandler {

	@ExceptionHandler(DomainException.class)
	ProblemDetail onDomain(DomainException e) {
		return problem(e.code(), e.getMessage());
	}

	@ExceptionHandler({ MethodArgumentTypeMismatchException.class, HttpMessageNotReadableException.class,
			MethodArgumentNotValidException.class, HandlerMethodValidationException.class,
			ConstraintViolationException.class })
	ProblemDetail onBadRequest(Exception e) {
		return problem(ErrorCode.BAD_REQUEST, "Malformed or invalid request");
	}

	@ExceptionHandler(DataIntegrityViolationException.class)
	ProblemDetail onConflict(DataIntegrityViolationException e) {
		ProblemDetail pd = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT,
				"Request conflicts with existing state");
		pd.setProperty("code", "CONFLICT");
		return pd;
	}

	@ExceptionHandler(Exception.class)
	ProblemDetail onOther(Exception e) {
		if (e instanceof ErrorResponse response) {
			ProblemDetail pd = response.getBody();
			pd.setProperty("code", pd.getStatus() >= 400 && pd.getStatus() < 500 ? "BAD_REQUEST" : "INTERNAL_ERROR");
			return pd;
		}
		ProblemDetail pd = ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR,
				"Unexpected server error");
		pd.setProperty("code", "INTERNAL_ERROR");
		return pd;
	}

	private static ProblemDetail problem(ErrorCode code, String detail) {
		ProblemDetail pd = ProblemDetail.forStatusAndDetail(HttpStatus.valueOf(code.status()), detail);
		pd.setProperty("code", code.name());
		return pd;
	}

}
