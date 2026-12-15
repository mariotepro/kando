package com.kando.config;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import org.springframework.boot.info.BuildProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.Optional;

@Configuration
public class OpenApiConfig {

    @Bean
    public OpenAPI kandoOpenApi(Optional<BuildProperties> buildProperties) {
        return new OpenAPI().info(new Info()
                .title("Kando API")
                .description("API REST del tablero Kanban Kando.")
                .version(buildProperties.map(BuildProperties::getVersion).orElse("dev")));
    }
}
