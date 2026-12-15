package com.kando.controller;

import com.kando.dto.BoardView;
import com.kando.dto.MoveRequest;
import com.kando.dto.TaskRequest;
import com.kando.model.Board;
import com.kando.model.BoardColumn;
import com.kando.model.KandoUser;
import com.kando.model.Task;
import com.kando.service.BoardService;
import com.kando.service.LabelService;
import com.kando.service.UserService;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseBody;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * MVC controller exposing the board page and its JSON endpoints.
 *
 * <p>Every endpoint resolves the authenticated {@link KandoUser} and passes it into
 * {@link BoardService}, which verifies ownership of whatever board/column/task/label is
 * being touched before doing anything else.
 */
@Controller
@RequiredArgsConstructor
public class BoardController {

    private static final String SORT_DIRECTION_ASC    = "asc";
    private static final String SORT_DIRECTION_DESC   = "desc";
    private static final int    STALE_DONE_THRESHOLD_DAYS = 7;

    private final BoardService boardService;
    private final LabelService labelService;
    private final UserService userService;

    /**
     * Renders the main board view.
     *
     * @param model page model
     * @param authentication current user
     * @param boardId board requested via the board switcher, defaults to the user's first board
     * @return board template name
     */
    @GetMapping("/board")
    public String board(Model model, Authentication authentication,
                        @RequestParam(required = false) Long boardId) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        Board activeBoard = boardService.resolveActiveBoard(user, boardId);
        List<BoardColumn> columns = boardService.findAllColumns(activeBoard.getId());
        Instant staleCutoff = Instant.now().minus(STALE_DONE_THRESHOLD_DAYS, ChronoUnit.DAYS);
        Set<Long> staleDoneTaskIds = boardService.findStaleDoneTaskIds(columns, staleCutoff);
        model.addAttribute("columns", columns);
        model.addAttribute("staleDoneTaskIds", staleDoneTaskIds);
        model.addAttribute("labels", labelService.findAll(activeBoard.getId()));
        model.addAttribute("boards", boardService.listBoards(user.getId()));
        model.addAttribute("activeBoard", activeBoard);
        model.addAttribute("userProfile", userService.getProfileOrFallback(user.getUsername()));
        return "board";
    }

    // ── Board REST endpoints ─────────────────────────────────────────────────

    /**
     * Lists the authenticated user's boards, creating the default one on first use.
     *
     * @param authentication current user
     * @return ordered boards
     */
    @Operation(tags = "Boards", summary = "Lists the authenticated user's boards")
    @GetMapping("/api/boards")
    @ResponseBody
    public ResponseEntity<List<Board>> listBoards(Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        boardService.resolveActiveBoard(user, null);
        return ResponseEntity.ok(boardService.listBoards(user.getId()));
    }

    /**
     * Loads a board with its columns, tasks and labels.
     *
     * @param id board identifier
     * @param authentication current user
     * @return board snapshot
     */
    @Operation(tags = "Boards", summary = "Returns a board with its columns, tasks and labels")
    @GetMapping("/api/boards/{id}")
    @ResponseBody
    public ResponseEntity<BoardView> getBoard(@PathVariable Long id, Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        Board board = boardService.requireOwnedBoard(id, user);
        List<BoardView.ColumnView> columns = boardService.findAllColumns(board.getId()).stream()
            .map(column -> new BoardView.ColumnView(
                column.getId(), column.getName(), column.isDone(), column.getTasks()))
            .toList();
        return ResponseEntity.ok(new BoardView(board, columns, labelService.findAll(board.getId())));
    }

    /**
     * Creates a new board for the authenticated user.
     *
     * @param body request body with the board name
     * @param authentication current user
     * @return created board
     */
    @Operation(tags = "Boards", summary = "Creates a new board for the authenticated user")
    @PostMapping("/api/boards")
    @ResponseBody
    public ResponseEntity<Board> createBoard(@RequestBody Map<String, String> body,
                                             Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        return ResponseEntity.ok(boardService.createBoard(user, body.get("name")));
    }

    /**
     * Renames a board owned by the authenticated user.
     *
     * @param id board identifier
     * @param body request body with the new board name
     * @param authentication current user
     * @return updated board
     */
    @Operation(tags = "Boards", summary = "Renames a board owned by the authenticated user")
    @PutMapping("/api/boards/{id}")
    @ResponseBody
    public ResponseEntity<Board> renameBoard(@PathVariable Long id,
                                             @RequestBody Map<String, String> body,
                                             Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        return ResponseEntity.ok(boardService.renameBoard(id, user, body.get("name")));
    }

    /**
     * Deletes a board owned by the authenticated user, with its columns and tasks.
     *
     * @param id board identifier
     * @param authentication current user
     * @return empty response
     */
    @Operation(tags = "Boards", summary = "Deletes a board owned by the authenticated user, with its columns and tasks")
    @DeleteMapping("/api/boards/{id}")
    @ResponseBody
    public ResponseEntity<Void> deleteBoard(@PathVariable Long id, Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        boardService.deleteBoard(id, user);
        return ResponseEntity.noContent().build();
    }

    // ── Column REST endpoints ─────────────────────────────────────────────────

    /**
     * Creates a new board column.
     *
     * @param body request body with the column name and owning board
     * @param authentication current user
     * @return created column
     */
    @Operation(tags = "Columns", summary = "Creates a new board column")
    @PostMapping("/api/columns")
    @ResponseBody
    public ResponseEntity<BoardColumn> createColumn(@RequestBody Map<String, Object> body,
                                                     Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        Long boardId = Long.parseLong(body.get("boardId").toString());
        return ResponseEntity.ok(boardService.createColumn((String) body.get("name"), boardId, user));
    }

    /**
     * Renames an existing column.
     *
     * @param id column identifier
     * @param body request body with the new column name
     * @param authentication current user
     * @return updated column
     */
    @Operation(tags = "Columns", summary = "Renames an existing column")
    @PutMapping("/api/columns/{id}")
    @ResponseBody
    public ResponseEntity<BoardColumn> renameColumn(@PathVariable Long id,
                                                    @RequestBody Map<String, String> body,
                                                    Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        return ResponseEntity.ok(boardService.renameColumn(id, user, body.get("name")));
    }

    /**
     * Deletes a column together with its tasks.
     *
     * @param id column identifier
     * @param authentication current user
     * @return empty response
     */
    @Operation(tags = "Columns", summary = "Deletes a column together with its tasks")
    @DeleteMapping("/api/columns/{id}")
    @ResponseBody
    public ResponseEntity<Void> deleteColumn(@PathVariable Long id, Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        boardService.deleteColumn(id, user);
        return ResponseEntity.noContent().build();
    }

    /**
     * Persists the current column order.
     *
     * @param orderedIds ordered column identifiers
     * @param authentication current user
     * @return empty response
     */
    @Operation(tags = "Columns", summary = "Persists the current column order")
    @PostMapping("/api/columns/reorder")
    @ResponseBody
    public ResponseEntity<Void> reorderColumns(@RequestBody List<Long> orderedIds, Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        boardService.reorderColumns(orderedIds, user);
        return ResponseEntity.ok().build();
    }

    /**
     * Reorders the tasks in a column by label while preserving parent/subtask blocks.
     *
     * @param id column identifier
     * @param direction sort direction requested by the board
     * @param authentication current user
     * @return empty response
     */
    @Operation(tags = "Columns", summary = "Reorders the tasks in a column by label, preserving parent/subtask blocks")
    @PostMapping("/api/columns/{id}/sort-by-label")
    @ResponseBody
    public ResponseEntity<Void> sortColumnByLabel(@PathVariable Long id,
                                                  @RequestParam(defaultValue = SORT_DIRECTION_ASC) String direction,
                                                  Authentication authentication) {
        boolean descending;
        if (SORT_DIRECTION_ASC.equalsIgnoreCase(direction)) {
            descending = false;
        } else if (SORT_DIRECTION_DESC.equalsIgnoreCase(direction)) {
            descending = true;
        } else {
            throw new IllegalArgumentException("Unsupported sort direction: " + direction);
        }

        KandoUser user = userService.getUserOrThrow(authentication.getName());
        boardService.sortColumnByLabel(id, descending, user);
        return ResponseEntity.ok().build();
    }

    // ── Task REST endpoints ───────────────────────────────────────────────────

    /**
     * Creates a lightweight task from the board quick-add input.
     *
     * @param body request body with title and column
     * @param authentication current user
     * @return created task
     */
    @Operation(tags = "Tasks", summary = "Creates a lightweight task from the board quick-add input")
    @PostMapping("/api/tasks/quick")
    @ResponseBody
    public ResponseEntity<Task> createQuick(@RequestBody Map<String, Object> body, Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        String title = (String) body.get("title");
        Long columnId = Long.parseLong(body.get("columnId").toString());
        Long labelId = body.get("labelId") == null ? null : Long.parseLong(body.get("labelId").toString());
        return ResponseEntity.ok(boardService.createQuick(title, columnId, labelId, user));
    }

    /**
     * Loads the task details shown in the modal.
     *
     * @param id task identifier
     * @param authentication current user
     * @return task details
     */
    @Operation(tags = "Tasks", summary = "Loads the task details shown in the modal")
    @GetMapping("/api/tasks/{id}")
    @ResponseBody
    public ResponseEntity<Task> getTask(@PathVariable Long id, Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        return ResponseEntity.ok(boardService.findTask(id, user));
    }

    /**
     * Returns the column-transition history for a task.
     *
     * @param id task identifier
     * @param authentication current user
     * @return ordered list of column transitions
     */
    @Operation(tags = "Tasks", summary = "Returns the column-transition history for a task")
    @GetMapping("/api/tasks/{id}/history")
    @ResponseBody
    public ResponseEntity<List<Map<String, String>>> getTaskHistory(@PathVariable Long id, Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        return ResponseEntity.ok(boardService.findTaskHistory(id, user));
    }

    /**
     * Updates task metadata from the modal.
     *
     * @param id task identifier
     * @param req validated task payload
     * @param authentication current user
     * @return updated task
     */
    @Operation(tags = "Tasks", summary = "Updates task metadata from the modal")
    @PutMapping("/api/tasks/{id}")
    @ResponseBody
    public ResponseEntity<Task> updateTask(@PathVariable Long id,
                                           @Valid @RequestBody TaskRequest req,
                                           Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        return ResponseEntity.ok(boardService.updateTask(id, req.getTitle(), req.getNotes(),
            req.getDueDate(), req.getLabelId(), req.getColumnId(), req.getParentTaskId(), user));
    }

    /**
     * Persists a drag-and-drop task move.
     *
     * @param id task identifier
     * @param req move payload
     * @param authentication current user
     * @return empty response
     */
    @Operation(tags = "Tasks", summary = "Persists a drag-and-drop task move")
    @PostMapping("/api/tasks/{id}/move")
    @ResponseBody
    public ResponseEntity<Void> moveTask(@PathVariable Long id,
                                         @RequestBody MoveRequest req,
                                         Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        boardService.moveTask(id, req.getTargetColumnId(), req.getNewPosition(), req.getParentTaskId(), user);
        return ResponseEntity.ok().build();
    }

    /**
     * Updates the completion state rendered by subtask checklists.
     *
     * @param id task identifier
     * @param body request body with the completion flag
     * @param authentication current user
     * @return updated task
     */
    @Operation(tags = "Tasks", summary = "Updates the completion state rendered by subtask checklists")
    @PutMapping("/api/tasks/{id}/completion")
    @ResponseBody
    public ResponseEntity<Task> updateTaskCompletion(@PathVariable Long id,
                                                     @RequestBody Map<String, Boolean> body,
                                                     Authentication authentication) {
        Boolean completed = body.get("completed");
        if (completed == null) {
            throw new IllegalArgumentException("Completion state is required");
        }
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        return ResponseEntity.ok(boardService.updateTaskCompletion(id, completed, user));
    }

    /**
     * Deletes the selected task.
     *
     * @param id task identifier
     * @param authentication current user
     * @return empty response
     */
    @Operation(tags = "Tasks", summary = "Deletes the selected task")
    @DeleteMapping("/api/tasks/{id}")
    @ResponseBody
    public ResponseEntity<Void> deleteTask(@PathVariable Long id, Authentication authentication) {
        KandoUser user = userService.getUserOrThrow(authentication.getName());
        boardService.deleteTask(id, user);
        return ResponseEntity.noContent().build();
    }
}
