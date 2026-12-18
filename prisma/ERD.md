```mermaid
erDiagram

        EventStatus {
            PENDING PENDING
PROCESSING PROCESSING
DELIVERED DELIVERED
PARTIALLY_FAILED PARTIALLY_FAILED
FAILED FAILED
        }
    


        DeliveryStatus {
            PENDING PENDING
SUCCESS SUCCESS
FAILED FAILED
DEAD_LETTERED DEAD_LETTERED
        }
    
  "Tenant" {
    String id "🗝️"
    String name 
    Boolean isDemo 
    DateTime createdAt 
    DateTime updatedAt 
    }
  

  "ApiKey" {
    String id "🗝️"
    String name 
    String keyHash 
    String keyPrefix 
    DateTime lastUsedAt "❓"
    DateTime revokedAt "❓"
    DateTime createdAt 
    }
  

  "WebhookEndpoint" {
    String id "🗝️"
    String url 
    String description "❓"
    String eventTypes 
    Boolean isActive 
    Boolean isProtectedDemo 
    Int timeoutMs 
    Int rateLimitMax "❓"
    Int rateLimitWindowMs "❓"
    String secret 
    String previousSecret "❓"
    DateTime previousSecretExpiresAt "❓"
    DateTime deletedAt "❓"
    DateTime createdAt 
    DateTime updatedAt 
    }
  

  "WebhookEvent" {
    String id "🗝️"
    String eventType 
    Json payload 
    String idempotencyKey "❓"
    EventStatus status 
    DateTime createdAt 
    DateTime updatedAt 
    }
  

  "Delivery" {
    String id "🗝️"
    DeliveryStatus status 
    Int attemptCount 
    Int retryBase 
    String lastError "❓"
    DateTime nextAttemptAt "❓"
    DateTime createdAt 
    DateTime updatedAt 
    }
  

  "DeliveryAttempt" {
    String id "🗝️"
    Int attemptNumber 
    DeliveryStatus status 
    Int httpStatusCode "❓"
    Int latencyMs "❓"
    String responseBodySnippet "❓"
    String errorMessage "❓"
    DateTime startedAt 
    DateTime completedAt "❓"
    DateTime createdAt 
    }
  
    "ApiKey" }o--|| "Tenant" : "tenant"
    "WebhookEndpoint" }o--|| "Tenant" : "tenant"
    "WebhookEvent" |o--|| "EventStatus" : "enum:status"
    "WebhookEvent" }o--|| "Tenant" : "tenant"
    "Delivery" |o--|| "DeliveryStatus" : "enum:status"
    "Delivery" }o--|| "WebhookEvent" : "event"
    "Delivery" }o--|| "WebhookEndpoint" : "endpoint"
    "DeliveryAttempt" |o--|| "DeliveryStatus" : "enum:status"
    "DeliveryAttempt" }o--|| "Delivery" : "delivery"
```
