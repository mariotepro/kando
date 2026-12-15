package com.kando.dto;

import com.kando.model.Board;
import com.kando.model.Label;
import com.kando.model.Task;

import java.util.List;

/**
 * Full snapshot of a board, used by clients that cannot read the Thymeleaf page.
 *
 * @param board the board itself
 * @param columns ordered columns with their ordered tasks
 * @param labels labels available on the board
 */
public record BoardView(Board board, List<ColumnView> columns, List<Label> labels) {

    /**
     * A column and the tasks it holds.
     *
     * @param id column identifier
     * @param name column name
     * @param done whether tasks in this column count as finished
     * @param tasks tasks ordered by position, subtasks included
     */
    public record ColumnView(Long id, String name, boolean done, List<Task> tasks) {
    }
}
